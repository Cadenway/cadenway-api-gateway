import * as schemas from '@cadenway/contracts/validators/internal/billing-service';
import {
  ProblemException,
  type InternalHttpClient,
  type InternalRequestInit,
} from '@cadenway/nest-common';
import { trace } from '@opentelemetry/api';
import type { z } from 'zod';

import {
  answered,
  expectBody,
  expectStatus,
  outsideContract,
  routeNotServed,
} from '../problems/upstream-answer.js';
import { getBillingServiceInternalRoutes } from './generated/billing-service.js';

/** Audience and upstream name of the signed Billing client. */
export const BILLING_SERVICE: string = 'billing-service';

/** Original Stripe delivery received by the public webhook. */
export interface StripeWebhookDelivery {
  // #region Properties
  /** Exact bytes supplied by Stripe. */
  readonly body: Buffer;

  /** Stripe-Signature value to verify against the original body. */
  readonly signature: string;
  // #endregion
}

/** A Billing answer whose subscription record version travels as `ETag`. */
export interface VersionedBillingAnswer<TBody> {
  // #region Properties
  /** The validated body. */
  readonly body: TBody;

  /** Strong entity tag of the subscription record, `"<version>"`. */
  readonly etag: string;
  // #endregion
}

/** The version a subscription mutation is made from and the key that makes it replayable. */
export interface BillingSubscriptionWrite {
  // #region Properties
  /** `If-Match` of the public request, `"<version>"`. */
  readonly ifMatch: string;

  /** `Idempotency-Key` of the public request, relayed unchanged. */
  readonly idempotencyKey: string;
  // #endregion
}

/** What the transport checks on a successful answer of one Billing operation. */
interface ResponsePolicy {
  // #region Properties
  /** `operationId` of the internal operation. */
  readonly operation: string;

  /** The success status the internal contract declares. */
  readonly status: 200 | 202 | 204;

  /** The `Cache-Control` the internal contract requires, compared without case. */
  readonly cacheControl: string;

  /** Largest decoded JSON body accepted, in bytes; `0` for a bodiless answer. */
  readonly limit: number;

  /** Whether the answer must carry the strong `ETag` of the subscription record. */
  readonly etag: boolean;
  // #endregion
}

const PRIVATE_NO_STORE = 'private, no-store';
const CATALOG_CACHE = 'private, max-age=300';
const QUOTA_STATUS_CACHE = 'private, max-age=60';
const SUBSCRIPTION_ETAG = /^"[0-9]{1,16}"$/u;
const SMALL_BODY_BYTES = 16 * 1024;
const DETAILS_BODY_BYTES = 64 * 1024;
const INVOICES_BODY_BYTES = 256 * 1024;

/**
 * `Retry-After` of a public route whose internal route the serving billing-service release does
 * not serve yet: 10 seconds, the half-open delay of the circuit breaker of `@cadenway/nest-common`.
 */
const UNSERVED_ROUTE_RETRY_AFTER_SECONDS = 10;

type Routes = ReturnType<typeof getBillingServiceInternalRoutes>;

/**
 * Awaits a call to an internal route a billing-service release may not serve yet. None of the
 * routes added by `@cadenway/contracts` 0.52 and 0.53 declares a `404`, so any `404` (the kit answers
 * `404 http.not-found` for a route it does not know) means the route is not served: it becomes
 * `503 upstream.unavailable` with `Retry-After`, and nothing ran on Billing.
 */
async function servedBy<TResponse>(
  operation: string,
  call: Promise<TResponse>,
): Promise<TResponse> {
  try {
    return await answered(BILLING_SERVICE, operation, call);
  } catch (error) {
    if (error instanceof ProblemException && error.problem.status === 404) {
      throw routeNotServed(BILLING_SERVICE, operation, UNSERVED_ROUTE_RETRY_AFTER_SECONDS, error);
    }
    throw error;
  }
}

/** Reads the strong subscription `ETag` of an answer and checks it names the body's version. */
function subscriptionEtag(
  operation: string,
  headers: Headers,
  version: number | undefined,
): string {
  const etag = headers.get('ETag');
  if (etag === null || !SUBSCRIPTION_ETAG.test(etag)) {
    throw outsideContract(BILLING_SERVICE, operation, 'no strong subscription ETag');
  }
  if (version !== undefined && etag !== `"${String(version)}"`) {
    throw outsideContract(BILLING_SERVICE, operation, 'an ETag that is not the body version');
  }
  return etag;
}

/**
 * Calls Billing with the signed user and organization context.
 *
 * Every answer is checked against its internal operation before the generated code reads it: the
 * success status, the `Cache-Control` of the contract, the subscription `ETag` where declared, the
 * JSON media type and a decoded byte limit. Reads (`GET`) keep the one retry of the internal HTTP
 * client; every write is sent with `idempotent: false` and never retried automatically, since it
 * may move money: a replay with the same `Idempotency-Key` is the client application's decision.
 */
export class BillingServiceClient {
  // #region Properties
  /** Generated Billing routes bound to the shared transport. */
  private readonly routes: Routes;

  /** The response policy of each operation, by `<METHOD> <path>`. */
  private readonly policies: ReadonlyMap<string, ResponsePolicy>;
  // #endregion

  // #region Constructor
  /** Binds the configured Billing transport. */
  public constructor(http: InternalHttpClient) {
    this.routes = getBillingServiceInternalRoutes(async (input, init) => {
      if (typeof input !== 'string') throw new Error('The Billing client requires a path.');
      const response = await http.fetch(input, init);
      if (init?.method === 'POST' && init.body instanceof Blob) {
        if (
          response.status !== 204 ||
          response.headers.get('Cache-Control')?.trim().toLowerCase() !== PRIVATE_NO_STORE
        ) {
          void response.body?.cancel().catch(() => undefined);
          throw outsideContract(
            BILLING_SERVICE,
            'receiveStripeBillingWebhookInternal',
            'invalid response headers',
          );
        }
        return response;
      }
      const key = `${(init?.method ?? 'GET').toUpperCase()} ${input.split('?', 1)[0] ?? ''}`;
      const policy = this.policies.get(key);
      if (policy === undefined) throw new Error(`No Billing response policy for ${key}.`);
      return bounded(response, policy);
    });
    const r = this.routes;
    const policies: readonly (readonly [string, ResponsePolicy])[] = [
      [
        `GET ${r.getGetBillingSubscriptionInternalUrl()}`,
        policy('getBillingSubscriptionInternal', 200, SMALL_BODY_BYTES),
      ],
      [
        `GET ${r.getGetBillingUsageInternalUrl()}`,
        policy('getBillingUsageInternal', 200, SMALL_BODY_BYTES),
      ],
      [
        `GET ${r.getGetBillingQuotaStatusInternalUrl()}`,
        {
          ...policy('getBillingQuotaStatusInternal', 200, SMALL_BODY_BYTES),
          cacheControl: QUOTA_STATUS_CACHE,
        },
      ],
      [
        `GET ${r.getGetBillingSubscriptionDetailsInternalUrl()}`,
        policy('getBillingSubscriptionDetailsInternal', 200, DETAILS_BODY_BYTES, true),
      ],
      [
        `PUT ${r.getUpdateBillingSeatsInternalUrl()}`,
        policy('updateBillingSeatsInternal', 200, SMALL_BODY_BYTES, true),
      ],
      [
        `DELETE ${r.getCancelBillingSeatChangeInternalUrl()}`,
        policy('cancelBillingSeatChangeInternal', 204, 0, true),
      ],
      [
        `PUT ${r.getScheduleBillingPlanChangeInternalUrl()}`,
        policy('scheduleBillingPlanChangeInternal', 200, SMALL_BODY_BYTES, true),
      ],
      [
        `DELETE ${r.getCancelBillingPlanChangeInternalUrl()}`,
        policy('cancelBillingPlanChangeInternal', 204, 0, true),
      ],
      [
        `POST ${r.getOpenBillingPortalInternalUrl()}`,
        policy('openBillingPortalInternal', 200, SMALL_BODY_BYTES),
      ],
      [
        `GET ${r.getListBillingPlansInternalUrl()}`,
        {
          ...policy('listBillingPlansInternal', 200, DETAILS_BODY_BYTES),
          cacheControl: CATALOG_CACHE,
        },
      ],
      [
        `POST ${r.getSubmitBillingSalesRequestInternalUrl()}`,
        policy('submitBillingSalesRequestInternal', 202, SMALL_BODY_BYTES),
      ],
      [
        `POST ${r.getStartBillingCheckoutInternalUrl()}`,
        policy('startBillingCheckoutInternal', 200, SMALL_BODY_BYTES),
      ],
      [
        `GET ${r.getListBillingInvoicesInternalUrl()}`,
        policy('listBillingInvoicesInternal', 200, INVOICES_BODY_BYTES),
      ],
    ];
    this.policies = new Map(policies);
  }
  // #endregion

  // #region Methods
  /**
   * Reads and validates the current organization's subscription and measured usage. `signal`
   * cancels the read when an aggregate (the deletion impact) stops waiting for it.
   */
  public async getSubscription(
    signal?: AbortSignal,
  ): Promise<z.output<typeof schemas.GetBillingSubscriptionInternalResponse>> {
    const operation = 'getBillingSubscriptionInternal';
    const response = await answered(
      BILLING_SERVICE,
      operation,
      this.routes.getBillingSubscriptionInternal(signal === undefined ? undefined : { signal }),
    );
    return expectBody(
      BILLING_SERVICE,
      operation,
      response,
      200,
      schemas.GetBillingSubscriptionInternalResponse,
    );
  }

  /**
   * Reads the monthly API call and automation run counters of the current organization. A
   * Billing release that does not serve the route yet (any `404`, which the operation does not
   * declare) becomes `503 upstream.unavailable` with `Retry-After`.
   */
  public async getUsage(): Promise<z.output<typeof schemas.GetBillingUsageInternalResponse>> {
    const operation = 'getBillingUsageInternal';
    const response = await servedBy(operation, this.routes.getBillingUsageInternal());
    return expectBody(
      BILLING_SERVICE,
      operation,
      response,
      200,
      schemas.GetBillingUsageInternalResponse,
    );
  }

  /**
   * Reads whether an organization has used up a monthly allowance, as the gateway itself: the
   * internal token carries the actor `{ type: 'system', id: 'api-gateway' }` and the given
   * organization, whatever the context of the current request, as the operation requires. The
   * answer must carry `Cache-Control: private, max-age=60`; a Billing release that does not serve
   * the route yet becomes `503 upstream.unavailable` with `Retry-After`.
   *
   * @param {string} organizationId - Organization of the verified personal API token.
   */
  public async getQuotaStatus(
    organizationId: string,
  ): Promise<z.output<typeof schemas.GetBillingQuotaStatusInternalResponse>> {
    const operation = 'getBillingQuotaStatusInternal';
    const traceId = trace.getActiveSpan()?.spanContext().traceId;
    const options: InternalRequestInit = {
      claims: {
        actor: { type: 'system', id: 'api-gateway' },
        organizationId,
        role: null,
        scopes: [],
        ...(traceId === undefined ? {} : { traceId }),
      },
    };
    const response = await servedBy(operation, this.routes.getBillingQuotaStatusInternal(options));
    return expectBody(
      BILLING_SERVICE,
      operation,
      response,
      200,
      schemas.GetBillingQuotaStatusInternalResponse,
    );
  }

  /** Reads the plan, seats, next invoice and payment details with the record `ETag`. */
  public async getSubscriptionDetails(): Promise<
    VersionedBillingAnswer<z.output<typeof schemas.GetBillingSubscriptionDetailsInternalResponse>>
  > {
    const operation = 'getBillingSubscriptionDetailsInternal';
    const response = await servedBy(operation, this.routes.getBillingSubscriptionDetailsInternal());
    const body = expectBody(
      BILLING_SERVICE,
      operation,
      response,
      200,
      schemas.GetBillingSubscriptionDetailsInternalResponse,
    );
    return { body, etag: subscriptionEtag(operation, response.headers, body.version) };
  }

  /** Changes the billed seats once, from the given version, under the given key. */
  public async updateSeats(
    body: z.input<typeof schemas.UpdateBillingSeatsInternalBody>,
    write: BillingSubscriptionWrite,
  ): Promise<VersionedBillingAnswer<z.output<typeof schemas.UpdateBillingSeatsInternalResponse>>> {
    const operation = 'updateBillingSeatsInternal';
    const response = await servedBy(
      operation,
      this.routes.updateBillingSeatsInternal(
        schemas.UpdateBillingSeatsInternalBody.parse(body),
        writeOptions(schemas.UpdateBillingSeatsInternalHeader, write),
      ),
    );
    const answer = expectBody(
      BILLING_SERVICE,
      operation,
      response,
      200,
      schemas.UpdateBillingSeatsInternalResponse,
    );
    return { body: answer, etag: subscriptionEtag(operation, response.headers, answer.version) };
  }

  /** Cancels the scheduled seat decrease once and returns the record `ETag`. */
  public async cancelSeatChange(write: BillingSubscriptionWrite): Promise<{ etag: string }> {
    const operation = 'cancelBillingSeatChangeInternal';
    const response = await servedBy(
      operation,
      this.routes.cancelBillingSeatChangeInternal(
        writeOptions(schemas.CancelBillingSeatChangeInternalHeader, write),
      ),
    );
    expectStatus(BILLING_SERVICE, operation, response, 204);
    return { etag: subscriptionEtag(operation, response.headers, undefined) };
  }

  /** Schedules the return to Free once, from the given version, under the given key. */
  public async schedulePlanChange(
    body: z.input<typeof schemas.ScheduleBillingPlanChangeInternalBody>,
    write: BillingSubscriptionWrite,
  ): Promise<
    VersionedBillingAnswer<z.output<typeof schemas.ScheduleBillingPlanChangeInternalResponse>>
  > {
    const operation = 'scheduleBillingPlanChangeInternal';
    const response = await servedBy(
      operation,
      this.routes.scheduleBillingPlanChangeInternal(
        schemas.ScheduleBillingPlanChangeInternalBody.parse(body),
        writeOptions(schemas.ScheduleBillingPlanChangeInternalHeader, write),
      ),
    );
    const answer = expectBody(
      BILLING_SERVICE,
      operation,
      response,
      200,
      schemas.ScheduleBillingPlanChangeInternalResponse,
    );
    return { body: answer, etag: subscriptionEtag(operation, response.headers, answer.version) };
  }

  /** Cancels the scheduled plan change once and returns the record `ETag`. */
  public async cancelPlanChange(write: BillingSubscriptionWrite): Promise<{ etag: string }> {
    const operation = 'cancelBillingPlanChangeInternal';
    const response = await servedBy(
      operation,
      this.routes.cancelBillingPlanChangeInternal(
        writeOptions(schemas.CancelBillingPlanChangeInternalHeader, write),
      ),
    );
    expectStatus(BILLING_SERVICE, operation, response, 204);
    return { etag: subscriptionEtag(operation, response.headers, undefined) };
  }

  /** Creates one Stripe Billing Portal session; never retried, each call makes a new session. */
  public async openPortal(
    body: z.input<typeof schemas.OpenBillingPortalInternalBody>,
  ): Promise<z.output<typeof schemas.OpenBillingPortalInternalResponse>> {
    const operation = 'openBillingPortalInternal';
    const options: InternalRequestInit = { idempotent: false };
    const response = await servedBy(
      operation,
      this.routes.openBillingPortalInternal(
        schemas.OpenBillingPortalInternalBody.parse(body),
        options,
      ),
    );
    return expectBody(
      BILLING_SERVICE,
      operation,
      response,
      200,
      schemas.OpenBillingPortalInternalResponse,
    );
  }

  /** Reads the plan catalog, which holds no organization data. */
  public async listPlans(): Promise<z.output<typeof schemas.ListBillingPlansInternalResponse>> {
    const operation = 'listBillingPlansInternal';
    const response = await servedBy(operation, this.routes.listBillingPlansInternal());
    return expectBody(
      BILLING_SERVICE,
      operation,
      response,
      200,
      schemas.ListBillingPlansInternalResponse,
    );
  }

  /** Records one sales request under the given key. */
  public async submitSalesRequest(
    body: z.input<typeof schemas.SubmitBillingSalesRequestInternalBody>,
    idempotencyKey: string,
  ): Promise<z.output<typeof schemas.SubmitBillingSalesRequestInternalResponse>> {
    const operation = 'submitBillingSalesRequestInternal';
    const options: InternalRequestInit = {
      headers: schemas.SubmitBillingSalesRequestInternalHeader.parse({
        'Idempotency-Key': idempotencyKey,
      }),
      idempotent: false,
    };
    const response = await servedBy(
      operation,
      this.routes.submitBillingSalesRequestInternal(
        schemas.SubmitBillingSalesRequestInternalBody.parse(body),
        options,
      ),
    );
    return expectBody(
      BILLING_SERVICE,
      operation,
      response,
      202,
      schemas.SubmitBillingSalesRequestInternalResponse,
    );
  }

  /** Starts one hosted Checkout with the current signed user and organization. */
  public async startCheckout(
    body: z.input<typeof schemas.StartBillingCheckoutInternalBody>,
    idempotencyKey: string,
  ): Promise<z.output<typeof schemas.StartBillingCheckoutInternalResponse>> {
    const operationName = 'startBillingCheckoutInternal';
    const options: InternalRequestInit = {
      headers: schemas.StartBillingCheckoutInternalHeader.parse({
        'Idempotency-Key': idempotencyKey,
      }),
      idempotent: false,
    };
    const response = await answered(
      BILLING_SERVICE,
      operationName,
      this.routes.startBillingCheckoutInternal(
        schemas.StartBillingCheckoutInternalBody.parse(body),
        options,
      ),
    );
    return expectBody(
      BILLING_SERVICE,
      operationName,
      response,
      200,
      schemas.StartBillingCheckoutInternalResponse,
    );
  }

  /** Reads an invoice page for the current signed user and organization. */
  public async listInvoices(params: {
    readonly cursor?: string;
    readonly limit?: number;
  }): Promise<z.output<typeof schemas.ListBillingInvoicesInternalResponse>> {
    const operationName = 'listBillingInvoicesInternal';
    const response = await answered(
      BILLING_SERVICE,
      operationName,
      this.routes.listBillingInvoicesInternal(
        schemas.ListBillingInvoicesInternalQueryParams.parse(params),
      ),
    );
    return expectBody(
      BILLING_SERVICE,
      operationName,
      response,
      200,
      schemas.ListBillingInvoicesInternalResponse,
    );
  }

  /** Relays Stripe's original signed bytes once under the gateway system identity. */
  public async receiveStripeWebhook(input: StripeWebhookDelivery): Promise<void> {
    const operation = 'receiveStripeBillingWebhookInternal';
    const traceId = trace.getActiveSpan()?.spanContext().traceId;
    const options: InternalRequestInit = {
      headers: { 'Stripe-Signature': input.signature },
      idempotent: false,
      claims: {
        actor: { type: 'system', id: 'api-gateway' },
        organizationId: null,
        role: null,
        scopes: [],
        ...(traceId === undefined ? {} : { traceId }),
      },
    };
    const response = await answered(
      BILLING_SERVICE,
      operation,
      this.routes.receiveStripeBillingWebhookInternal(
        new Blob([Uint8Array.from(input.body)], { type: 'application/json' }),
        options,
      ),
    );
    expectStatus(BILLING_SERVICE, operation, response, 204);
    if (response.headers.get('Cache-Control')?.trim().toLowerCase() !== PRIVATE_NO_STORE) {
      throw outsideContract(BILLING_SERVICE, operation, 'missing Cache-Control private, no-store');
    }
  }
  // #endregion
}

/** Builds the private response policy of one operation. */
function policy(
  operation: string,
  status: ResponsePolicy['status'],
  limit: number,
  etag = false,
): ResponsePolicy {
  return { operation, status, cacheControl: PRIVATE_NO_STORE, limit, etag };
}

/** Options of a subscription mutation: its validated headers, never retried automatically. */
function writeOptions(
  header: z.ZodType<Readonly<Record<string, string>>>,
  write: BillingSubscriptionWrite,
): InternalRequestInit {
  return {
    headers: header.parse({
      'If-Match': write.ifMatch,
      'Idempotency-Key': write.idempotencyKey,
    }),
    idempotent: false,
  };
}

/**
 * Checks the headers of a successful Billing answer and bounds the bytes of its body before the
 * generated code reads it. An answer outside its policy is cancelled unread.
 */
function bounded(response: Response, policy: ResponsePolicy): Response {
  const { operation, limit } = policy;
  const body = response.body;
  const length = response.headers.get('Content-Length');
  const encoding = response.headers.get('Content-Encoding')?.trim().toLowerCase();
  const identityEncoding = encoding === undefined || encoding === 'identity';
  const etag = response.headers.get('ETag');
  if (
    response.status !== policy.status ||
    response.headers.get('Cache-Control')?.trim().toLowerCase() !== policy.cacheControl ||
    (policy.etag && (etag === null || !SUBSCRIPTION_ETAG.test(etag)))
  ) {
    void body?.cancel().catch(() => undefined);
    throw outsideContract(BILLING_SERVICE, operation, 'invalid response headers');
  }
  if (policy.status === 204) {
    void body?.cancel().catch(() => undefined);
    return new Response(null, { status: 204, headers: response.headers });
  }
  if (
    body === null ||
    !/^application\/json(?:\s*;|$)/iu.test(response.headers.get('Content-Type') ?? '') ||
    (identityEncoding && length !== null && (!/^\d+$/u.test(length) || Number(length) > limit))
  ) {
    void body?.cancel().catch(() => undefined);
    throw outsideContract(BILLING_SERVICE, operation, 'invalid response headers');
  }
  let received = 0;
  const limitedBody = body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        received += chunk.byteLength;
        if (received > limit) {
          throw outsideContract(BILLING_SERVICE, operation, 'response exceeds its byte limit');
        }
        controller.enqueue(chunk);
      },
      flush() {
        if (identityEncoding && length !== null && received !== Number(length)) {
          throw outsideContract(BILLING_SERVICE, operation, 'response length did not match');
        }
      },
    }),
  );
  return new Response(limitedBody, { status: response.status, headers: response.headers });
}
