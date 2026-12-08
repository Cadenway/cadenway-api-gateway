import type {
  AuditEntryPage,
  ExportAuditLogInternalParams,
  InvitationLink,
  InvitationLinkCreation,
  InvitationLinkPreview,
  ListAuditLogInternalParams,
  ListOwnedOrganizationDeletionsInternalParams,
  ListReceivedOwnershipTransfersInternalParams,
  OrganizationDeletionRequest,
  OrganizationDeletionScheduled,
  OrganizationMemberCounts,
  OwnedOrganizationDeletionPage,
  OwnershipTransfer,
  OwnershipTransferRequest,
  ReceivedOwnershipTransferPage,
  Invitation,
  InvitationBatch,
  InvitationBatchResult,
  InvitationPage,
  InvitationState,
  ListInvitationsInternalParams,
  ListMembersInternalParams,
  ListMembersQuery,
  ListMyOrganizationsInternalParams,
  ListReceivedInvitationsInternalParams,
  Member,
  MemberPage,
  MemberPatch,
  MyOrganization,
  MyOrganizationPage,
  Organization,
  OrganizationCreated,
  OrganizationCreation,
  OrganizationPatch,
  ProfileMediaReservation,
  ProfileMediaReservationState,
  ReceivedInvitationPage,
  StartOrganizationLogoUpload,
} from '@cadenway/contracts/types/internal/organization-service';
import {
  LookupMemberNamesInternalBody,
  LookupMemberNamesInternalResponse,
  CheckAutomationRecipientInternalBody,
  CheckAutomationRecipientInternalResponse,
  AcceptInvitationInternalResponse,
  ChangeMemberRoleInternalResponse,
  CreateOrganizationInternalResponse,
  CreateOrganizationKeyedInternalResponse,
  GetInvitationInternalResponse,
  GetMemberInternalResponse,
  GetOrganizationInternalResponse,
  GetOrganizationLogoUploadStateInternalResponse,
  InviteMembersInternalResponse,
  InviteMembersKeyedInternalResponse,
  ListInvitationsInternalResponse,
  ListMembersInternalResponse,
  QueryListMembersInternalBody,
  QueryListMembersInternalResponse,
  ListMyOrganizationsInternalResponse,
  ListReceivedInvitationsInternalResponse,
  ResendInvitationInternalResponse,
  ReserveOrganizationLogoUploadInternalResponse,
  UpdateOrganizationInternalResponse,
  AcceptInvitationLinkInternalResponse,
  AcceptOwnershipTransferInternalResponse,
  CreateInvitationLinkInternalResponse,
  GetInvitationLinkInternalResponse,
  GetOrganizationDeletionImpactInternalResponse,
  GetOwnershipTransferInternalResponse,
  InspectInvitationLinkInternalResponse,
  ListAuditLogInternalResponse,
  ListOwnedOrganizationDeletionsInternalResponse,
  ListReceivedOwnershipTransfersInternalResponse,
  RegenerateInvitationLinkInternalResponse,
  RequestOwnershipTransferInternalResponse,
  ScheduleOrganizationDeletionInternalResponse,
} from '@cadenway/contracts/validators/internal/organization-service';
import {
  ProblemException,
  type InternalHttpClient,
  type InternalRequestInit,
  type InternalTokenClaims,
} from '@cadenway/nest-common';
import { trace } from '@opentelemetry/api';
import type { z } from 'zod';

import { currentClientAddress } from '../infrastructure/http/client-address-context.js';
import { accountClaims } from '../infrastructure/http/account-claims.js';
import { readCsvBody } from '../infrastructure/http/csv-body-stream.js';
import { observeResponses } from '../infrastructure/http/response-observation.js';
import { isProblemStatus } from '../problems/public-problem.js';

import {
  answered as answeredBy,
  expectBody as expectBodyOf,
  expectStatus as expectStatusOf,
  KeyedAnswerProblemException,
  outcomeUnknown,
  outsideContract,
  routeNotServed,
  type GeneratedResponse,
} from '../problems/upstream-answer.js';
import { getOrganizationServiceInternalRoutes } from './generated/organization-service.js';

/**
 * Constant ORGANIZATION_SERVICE
 *
 * @description
 * Name of organization-service: the `aud` of the internal tokens of its calls, the name of its
 * circuit breaker and the `details.service` of the problems its calls raise.
 *
 * @type {string}
 */
export const ORGANIZATION_SERVICE: string = 'organization-service';

/**
 * Type OrganizationServiceRoutes
 *
 * @description
 * The functions orval generated from `openapi/internal/organization-service.yaml`.
 *
 * @type {ReturnType<typeof getOrganizationServiceInternalRoutes>}
 */
type OrganizationServiceRoutes = ReturnType<typeof getOrganizationServiceInternalRoutes>;

/**
 * Constant EMPTY_REQUEST
 *
 * @description
 * The empty object the action routes carry as their body (`EmptyRequest` of the contract).
 *
 * @type {Readonly<Record<string, never>>}
 */
const EMPTY_REQUEST: Readonly<Record<string, never>> = Object.freeze({});

/**
 * Constant KEYED_BATCH_RETRY_AFTER_SECONDS
 *
 * @description
 * `Retry-After` of a keyed invitation batch the serving organization-service release cannot
 * replay yet (a rollout or a rollback in progress): 10 seconds, the half-open delay of the
 * circuit breaker of `@cadenway/nest-common`, which is how long the gateway itself waits before
 * trying an unavailable service again.
 *
 * @type {number}
 */
const KEYED_BATCH_RETRY_AFTER_SECONDS: number = 10;

/**
 * Constant UNSERVED_ROUTE_RETRY_AFTER_SECONDS
 *
 * @description
 * `Retry-After` of a public route whose internal route the serving organization-service release
 * does not serve yet: the half-open delay of the circuit breaker, as for the keyed batch.
 *
 * @type {number}
 */
const UNSERVED_ROUTE_RETRY_AFTER_SECONDS: number = KEYED_BATCH_RETRY_AFTER_SECONDS;

/** Longest time the body of the audit log export may take, capped by the request budget. */
const AUDIT_LOG_EXPORT_TIMEOUT_MS: number = 120_000;

/** The `Content-Type` of the audit log export: UTF-8 CSV. */
const CSV_CONTENT_TYPE: RegExp = /^text\/csv(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/iu;

/**
 * The `Content-Disposition` of the audit log export: an attachment with a safe `.csv` basename,
 * without path segments, quotes or control characters.
 */
const CSV_ATTACHMENT: RegExp =
  /^attachment;\s*filename="([A-Za-z0-9][A-Za-z0-9._-]{0,250}\.csv)"$/u;

/** The private cache policy organization-service declares on audit log and invitation link reads. */
const PRIVATE_NO_STORE: string = 'private, no-store';

/**
 * The audit log export as organization-service streams it: the safe filename it chose and the CSV
 * bytes, read as they come.
 */
export interface AuditLogExport {
  // #region Properties
  /** Basename of the file, `<slug>-audit-log-<YYYY-MM-DD>.csv`. */
  readonly filename: string;

  /** The CSV bytes; ending the iteration early cancels the upstream body. */
  readonly content: AsyncIterable<Uint8Array>;
  // #endregion
}

/**
 * Function anonymousClaims
 *
 * @description
 * Claims of a call made for nobody yet: the inspection of an invitation link, which needs no
 * session and ignores one that comes along. No id, organization, role or scope; the trace id of
 * the request when there is one.
 *
 * @returns {InternalRequestInit} The options that make the internal HTTP client sign these claims.
 */
function anonymousClaims(): InternalRequestInit {
  const traceId: string | undefined = trace.getActiveSpan()?.spanContext().traceId;
  const claims: InternalTokenClaims = {
    actor: { type: 'anonymous', id: null },
    organizationId: null,
    role: null,
    scopes: [],
    ...(traceId === undefined ? {} : { traceId }),
  };
  return { claims };
}

/**
 * Function servedBy
 *
 * @description
 * Awaits a call to an internal route that a release of organization-service may not serve yet. A
 * `404` whose code is none of those the route declares comes from such a release (the kit answers
 * `404 http.not-found` for a route it does not know): it becomes `503 upstream.unavailable` with
 * `Retry-After`, and nothing ran. Any other outcome is the one of `answered`.
 *
 * @param {string} operation - `operationId` of the call.
 * @param {readonly string[]} declared404 - The `404` codes the internal route declares.
 * @param {Promise<TResponse>} call - The generated call.
 * @returns {Promise<TResponse>} What the call resolved with.
 * @throws {ProblemException} 503 `upstream.unavailable` with a retry delay when the route is not
 *   served, or the problem of the internal HTTP client.
 */
async function servedBy<TResponse>(
  operation: string,
  declared404: readonly string[],
  call: Promise<TResponse>,
): Promise<TResponse> {
  try {
    return await answered(operation, call);
  } catch (error) {
    if (
      error instanceof ProblemException &&
      error.problem.status === 404 &&
      !declared404.includes(error.problem.code)
    ) {
      throw routeNotServed(
        ORGANIZATION_SERVICE,
        operation,
        UNSERVED_ROUTE_RETRY_AFTER_SECONDS,
        error,
      );
    }
    throw error;
  }
}

/**
 * Function expectPrivateNoStore
 *
 * @description
 * Checks the `Cache-Control: private, no-store` an internal read declares as required.
 *
 * @param {string} operation - `operationId` of the call.
 * @param {Headers} headers - Headers of the response.
 * @throws {ProblemException} 503 `upstream.failed` without it.
 */
function expectPrivateNoStore(operation: string, headers: Headers): void {
  if (headers.get('Cache-Control')?.trim().toLowerCase() !== PRIVATE_NO_STORE) {
    throw outsideContract(ORGANIZATION_SERVICE, operation, 'missing private no-store');
  }
}

/**
 * Function expectStatus
 *
 * @description
 * Checks that a response of organization-service has the success status of its operation.
 *
 * @param {string} operation - `operationId` of the call.
 * @param {GeneratedResponse} response - Response of the generated function.
 * @param {number} status - Success status of the operation.
 * @throws {ProblemException} 503 `upstream.failed` for another status.
 */
function expectStatus(operation: string, response: GeneratedResponse, status: number): void {
  expectStatusOf(ORGANIZATION_SERVICE, operation, response, status);
}

/**
 * Function expectBody
 *
 * @description
 * Checks a response of organization-service against its operation: the success status, then the
 * body against the zod validator of `@cadenway/contracts`, keeping the members of the contract
 * only.
 *
 * @param {string} operation - `operationId` of the call.
 * @param {GeneratedResponse} response - Response of the generated function.
 * @param {number} status - Success status of the operation.
 * @param {TSchema} schema - Validator of the success body.
 * @returns {z.output<TSchema>} The validated body.
 * @throws {ProblemException} 503 `upstream.failed` when the status or the body does not match.
 */
function expectBody<TSchema extends z.ZodType>(
  operation: string,
  response: GeneratedResponse,
  status: number,
  schema: TSchema,
): z.output<TSchema> {
  return expectBodyOf(ORGANIZATION_SERVICE, operation, response, status, schema);
}

/**
 * Function answered
 *
 * @description
 * Awaits a generated call of organization-service: a body that is not JSON becomes
 * `503 upstream.failed` without being quoted.
 *
 * @param {string} operation - `operationId` of the call.
 * @param {Promise<TResponse>} call - The generated call.
 * @returns {Promise<TResponse>} What the call resolved with.
 * @throws {ProblemException} 503 `upstream.failed` for a body that is not JSON.
 */
function answered<TResponse>(operation: string, call: Promise<TResponse>): Promise<TResponse> {
  return answeredBy(ORGANIZATION_SERVICE, operation, call);
}

/**
 * Function ifMatchHeader
 *
 * @description
 * The request options that relay the `If-Match` of the public request unchanged, or none.
 *
 * @param {string | undefined} ifMatch - `If-Match` of the public request.
 * @returns {RequestInit} The options of the generated call.
 */
function ifMatchHeader(ifMatch: string | undefined): RequestInit {
  return ifMatch === undefined ? {} : { headers: { 'If-Match': ifMatch } };
}

/** Checks the version header of a successful organization logo mutation. */
function logoEtag(
  operation: string,
  response: GeneratedResponse & { readonly headers: Headers },
): { etag: string } {
  expectStatus(operation, response, 204);
  const etag = response.headers.get('ETag');
  if (etag === null || !/^"[1-9][0-9]*"$/u.test(etag)) {
    throw outsideContract(ORGANIZATION_SERVICE, operation, 'no strong organization logo ETag');
  }
  return { etag };
}

/** The header that proves organization-service honoured the key of a keyed creation. */
const IDEMPOTENCY_KEY_STATUS: string = 'Idempotency-Key-Status';

/** A `Retry-After` given in whole seconds, the only form organization-service sends. */
const DELAY_SECONDS: RegExp = /^[0-9]+$/u;

/**
 * A keyed creation, as organization-service answered it: the organization and its invitations,
 * and the `Idempotency-Key-Status` of the answer, as received.
 */
export interface KeyedOrganizationCreated {
  // #region Properties
  /** The organization and the outcome of each address, checked against the contract. */
  readonly created: OrganizationCreated;

  /** `recorded` for a creation of this request, `replayed` for the one recorded under the key. */
  readonly idempotencyKeyStatus: string;
  // #endregion
}

/** The headers of the last answer of a keyed creation, read before its body. */
interface KeyedAnswerHeaders {
  // #region Properties
  /** HTTP status of the answer. */
  readonly status: number;

  /** `Idempotency-Key-Status`, absent when the answer has none or an empty one. */
  readonly idempotencyKeyStatus: string | undefined;

  /** `Retry-After` in whole seconds, absent when the answer has none in that form. */
  readonly retryAfter: string | undefined;
  // #endregion
}

/**
 * Function nonEmpty
 *
 * @description
 * A header value, or `undefined` when it is absent or empty.
 *
 * @param {string | null} value - The header value, as `Headers.get` reads it (already trimmed).
 * @returns {string | undefined} The value.
 */
function nonEmpty(value: string | null): string | undefined {
  return value === null || value === '' ? undefined : value;
}

/**
 * Function delaySeconds
 *
 * @description
 * A `Retry-After` in whole seconds, or `undefined` for any other value.
 *
 * @param {string | null} value - The header value.
 * @returns {string | undefined} The value, unchanged.
 */
function delaySeconds(value: string | null): string | undefined {
  return value !== null && DELAY_SECONDS.test(value) ? value : undefined;
}

/**
 * Function keyedCreationFailure
 *
 * @description
 * Translates the failure of a keyed creation. A client error whose answer carried
 * `Idempotency-Key-Status` is the refusal of the creation: it keeps its headers. Any other
 * problem leaves the outcome unknown: `503 upstream.unavailable` with `Retry-After`. An error that
 * is not a problem (a programming error, the cancellation of the request) is returned unchanged.
 *
 * @param {unknown} error - What the call failed with.
 * @param {KeyedAnswerHeaders | undefined} answer - The headers of its last answer, if any.
 * @returns {unknown} The error to throw.
 */
function keyedCreationFailure(error: unknown, answer: KeyedAnswerHeaders | undefined): unknown {
  if (!(error instanceof ProblemException)) {
    return error;
  }
  const { status, code, detail, details } = error.problem;
  // The headers belong to the answer the problem was read from: same status, never a 503.
  const keyed: KeyedAnswerHeaders | undefined = answer?.status === status ? answer : undefined;
  if (status !== 503 && isProblemStatus(status) && keyed?.idempotencyKeyStatus !== undefined) {
    return new KeyedAnswerProblemException(
      {
        status,
        code,
        ...(detail === undefined ? {} : { detail }),
        ...(details === undefined ? {} : { details }),
        cause: error,
      },
      keyed.idempotencyKeyStatus,
      keyed.retryAfter,
    );
  }
  return outcomeUnknown(ORGANIZATION_SERVICE, error);
}

/**
 * Class OrganizationServiceClient
 *
 * @description
 * Outgoing adapter of organization-service: the functions generated from
 * `openapi/internal/organization-service.yaml`, called through one `InternalHttpClient` of
 * `@cadenway/nest-common`, behind the ports of the organization, member and invitation routes.
 *
 * - Every call carries an internal token signed by the gateway with
 *   `aud: organization-service`, for the user of the current organization context: the
 *   organization, role and scopes the introspection of the request returned. organization-service
 *   decides every role rule from its own members, never from that role.
 * - The internal HTTP client gives each call the time left to the request (2 seconds at most), one
 *   retry after a connection error or a `503` for an idempotent call (`GET`, and `DELETE` but the
 *   removal of a member and logo mutations; the `POST` and `PATCH` calls are not retried, but the
 *   keyed invitation batch, whose `Idempotency-Key` makes a repeat safe), and the
 *   circuit breaker of organization-service. It throws its problems: a relayed client error, or
 *   `503 upstream.*`.
 * - Every success is checked against the internal contract before it is returned; a mismatch is
 *   `503 upstream.failed`.
 */
export class OrganizationServiceClient {
  // #region Properties
  /**
   * Property routes
   *
   * @description
   * The generated functions, bound to the `fetch` of the internal HTTP client.
   *
   * @type {OrganizationServiceRoutes}
   * @readonly
   */
  private readonly routes: OrganizationServiceRoutes;

  /**
   * Property fetchRelayed
   *
   * @description
   * The `fetch` of every call: the internal HTTP client, with the trusted client address of the
   * request in `X-Forwarded-For`.
   *
   * @type {(path: string, init?: InternalRequestInit) => Promise<Response>}
   * @readonly
   */
  private readonly fetchRelayed: (path: string, init?: InternalRequestInit) => Promise<Response>;
  // #endregion

  // #region Constructor
  /**
   * Constructor
   *
   * @description
   * Binds the generated functions to the internal HTTP client of organization-service, which
   * resolves the generated paths (`/internal/v1/...`) against `ORGANIZATION_SERVICE_URL`. Every
   * call relayed for a request carries `X-Forwarded-For` with the one client address the gateway
   * trusts (`request.ip` behind the one trusted proxy hop), which organization-service records in
   * the audit entries of the action; a call made outside a request carries none.
   *
   * @param {InternalHttpClient} http - Internal HTTP client built for organization-service.
   * @constructor
   */
  public constructor(http: InternalHttpClient) {
    this.fetchRelayed = (path: string, init?: InternalRequestInit): Promise<Response> => {
      const address: string | undefined = currentClientAddress();
      if (address === undefined) return http.fetch(path, init);
      const headers = new Headers(init?.headers);
      headers.set('X-Forwarded-For', address);
      return http.fetch(path, { ...init, headers });
    };
    this.routes = getOrganizationServiceInternalRoutes(
      async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
        if (typeof input !== 'string') {
          throw new Error('The generated organization-service client passes a path.');
        }
        return this.fetchRelayed(input, init);
      },
    );
  }
  // #endregion

  // #region Methods
  /** Resolves the names of requested current members within the verified organization. */
  public async lookupMemberNames(
    userIds: readonly string[],
    signal?: AbortSignal,
  ): Promise<z.output<typeof LookupMemberNamesInternalResponse>> {
    const operation = 'lookupMemberNamesInternal';
    const request = LookupMemberNamesInternalBody.safeParse({ userIds });
    if (!request.success) {
      throw new Error('The gateway built lookupMemberNamesInternal outside the internal contract.');
    }
    return expectBody(
      operation,
      await answered(
        operation,
        this.routes.lookupMemberNamesInternal(request.data, {
          signal,
          idempotent: false,
        } as InternalRequestInit),
      ),
      200,
      LookupMemberNamesInternalResponse,
    );
  }

  /**
   * Method createOrganization
   *
   * @description
   * `POST /internal/v1/organizations`: an organization owned by the user, with its invitations.
   *
   * @param {OrganizationCreation} creation - Name, address, team size, use and addresses.
   * @returns {Promise<OrganizationCreated>} The organization and the outcome of each address.
   */
  public async createOrganization(creation: OrganizationCreation): Promise<OrganizationCreated> {
    return expectBody(
      'createOrganizationInternal',
      await answered(
        'createOrganizationInternal',
        this.routes.createOrganizationInternal(creation),
      ),
      201,
      CreateOrganizationInternalResponse,
    );
  }

  /**
   * Method createOrganizationKeyed
   *
   * @description
   * `POST /internal/v1/organization-creations`, with the `Idempotency-Key` of the public request
   * relayed unchanged: organization-service records the first final answer of the key, a `201` or
   * a refusal of the creation, and replays it for an equivalent body. The key never goes to
   * `POST /internal/v1/organizations`, so no keyed creation ever runs without replay protection.
   *
   * Only an answer that carries `Idempotency-Key-Status` comes from the creation itself. On this
   * route alone, the client keeps that header and `Retry-After` on problem answers, which the
   * internal HTTP client otherwise drops (the "Errors" of the internal contract):
   *
   * - a `201` with the header resolves with the organization and the header, as received;
   * - a client error with the header rejects with a `KeyedAnswerProblemException` carrying both
   *   headers, as received;
   * - any other outcome (an answer without the header: a `401` or `403` of the internal token
   *   guard, a `400` of its validation, a `404` of a release without the route, a `5xx`; a `201`
   *   outside its contract; no answer, a timeout, an open circuit) leaves the outcome of the
   *   creation unknown and rejects with `503 upstream.unavailable` and `Retry-After`
   *   (`outcomeUnknown`), never with the header.
   *
   * Never retried, though it carries a key: the gateway forwards a retry of the client as
   * received and adds none of its own. It has the ordinary deadline of the internal HTTP client.
   *
   * @param {OrganizationCreation} creation - Name, address, team size, use and addresses.
   * @param {string} idempotencyKey - `Idempotency-Key` of the public request, a UUIDv7.
   * @returns {Promise<KeyedOrganizationCreated>} The organization, the outcome of each address and
   *   `Idempotency-Key-Status` (`recorded` or `replayed`).
   * @throws {KeyedAnswerProblemException} The refusal of the creation, with its headers.
   * @throws {RetryableProblemException} 503 `upstream.unavailable` when the outcome is unknown.
   */
  public async createOrganizationKeyed(
    creation: OrganizationCreation,
    idempotencyKey: string,
  ): Promise<KeyedOrganizationCreated> {
    const operation = 'createOrganizationKeyedInternal';
    const observed: { answer?: KeyedAnswerHeaders } = {};
    const observer = (response: Response): void => {
      observed.answer = {
        status: response.status,
        idempotencyKeyStatus: nonEmpty(response.headers.get(IDEMPOTENCY_KEY_STATUS)),
        retryAfter: delaySeconds(response.headers.get('Retry-After')),
      };
    };
    let created: OrganizationCreated;
    let idempotencyKeyStatus: string | undefined;
    try {
      const response = await observeResponses(observer, () =>
        answered(
          operation,
          this.routes.createOrganizationKeyedInternal(creation, {
            idempotent: false,
            headers: { 'Idempotency-Key': idempotencyKey },
          } as InternalRequestInit),
        ),
      );
      created = expectBody(operation, response, 201, CreateOrganizationKeyedInternalResponse);
      idempotencyKeyStatus = nonEmpty(response.headers.get(IDEMPOTENCY_KEY_STATUS));
    } catch (error) {
      throw keyedCreationFailure(error, observed.answer);
    }
    if (idempotencyKeyStatus === undefined) {
      throw outcomeUnknown(
        ORGANIZATION_SERVICE,
        new Error(`${ORGANIZATION_SERVICE} answered ${operation} without Idempotency-Key-Status.`),
      );
    }
    return { created, idempotencyKeyStatus };
  }

  /**
   * Method listMyOrganizations
   *
   * @description
   * `GET /internal/v1/organizations`: the organizations of the user.
   *
   * @param {ListMyOrganizationsInternalParams} page - Cursor and page size.
   * @returns {Promise<MyOrganizationPage>} One page of organizations.
   */
  public async listMyOrganizations(
    page: ListMyOrganizationsInternalParams,
  ): Promise<MyOrganizationPage> {
    return expectBody(
      'listMyOrganizationsInternal',
      await answered('listMyOrganizationsInternal', this.routes.listMyOrganizationsInternal(page)),
      200,
      ListMyOrganizationsInternalResponse,
    );
  }

  /**
   * Method getOrganization
   *
   * @description
   * `GET /internal/v1/organization`: the organization of the context.
   *
   * @returns {Promise<Organization>} The organization, with the role of the user in it.
   */
  public async getOrganization(signal?: AbortSignal): Promise<Organization> {
    return expectBody(
      'getOrganizationInternal',
      await answered(
        'getOrganizationInternal',
        this.routes.getOrganizationInternal(signal ? { signal } : undefined),
      ),
      200,
      GetOrganizationInternalResponse,
    );
  }

  /** Reads the live private recipient decision in the signed organization. */
  public async checkAutomationRecipient(userId: string): Promise<boolean> {
    const operation = 'checkAutomationRecipientInternal';
    const body = CheckAutomationRecipientInternalBody.parse({ userId });
    const options: InternalRequestInit = { idempotent: true };
    const response = await answered(
      operation,
      this.routes.checkAutomationRecipientInternal(body, options),
    );
    const decision = expectBody(
      operation,
      response,
      200,
      CheckAutomationRecipientInternalResponse.strict(),
    );
    if (response.headers.get('Cache-Control')?.trim().toLowerCase() !== 'private, no-store') {
      throw outsideContract(ORGANIZATION_SERVICE, operation, 'missing private no-store');
    }
    return decision.eligible;
  }

  /** Reserves a logo in the verified organization and relays the optional replay key. */
  public async reserveOrganizationLogoUpload(
    body: { readonly contentType: string; readonly sizeBytes: number },
    idempotencyKey: string | undefined,
  ): Promise<ProfileMediaReservation> {
    const operation = 'reserveOrganizationLogoUploadInternal';
    const options: InternalRequestInit = {
      idempotent: false,
      ...(idempotencyKey === undefined ? {} : { headers: { 'Idempotency-Key': idempotencyKey } }),
    };
    // The generated MIME type lists accepted values. The owner checks live authorization and
    // reservation replay before applying that policy, including the contracted 422 refusals.
    const declaration: StartOrganizationLogoUpload = {
      contentType: body.contentType as StartOrganizationLogoUpload['contentType'],
      sizeBytes: body.sizeBytes,
    };
    const response = await answered(
      operation,
      this.routes.reserveOrganizationLogoUploadInternal(declaration, options),
    );
    const reservation = expectBody(
      operation,
      response,
      201,
      ReserveOrganizationLogoUploadInternalResponse,
    );
    const location = this.routes.getGetOrganizationLogoUploadStateInternalUrl(reservation.uploadId);
    if (response.headers.get('Location')?.toLowerCase() !== location.toLowerCase()) {
      throw outsideContract(
        ORGANIZATION_SERVICE,
        operation,
        'an inconsistent reservation Location',
      );
    }
    return reservation;
  }

  /** Reads this organization's reservation state before Storage preparation. */
  public async getOrganizationLogoUploadState(
    uploadId: string,
  ): Promise<ProfileMediaReservationState> {
    const operation = 'getOrganizationLogoUploadStateInternal';
    const response = await answered(
      operation,
      this.routes.getOrganizationLogoUploadStateInternal(uploadId),
    );
    const reservation = expectBody(
      operation,
      response,
      200,
      GetOrganizationLogoUploadStateInternalResponse,
    );
    if (reservation.uploadId.toLowerCase() !== uploadId.toLowerCase()) {
      throw outsideContract(ORGANIZATION_SERVICE, operation, 'an inconsistent reservation id');
    }
    return reservation;
  }

  /** Commits the prepared logo once and returns Organization's current ETag. */
  public async setOrganizationLogo(
    uploadId: string,
    ifMatch: string | undefined,
  ): Promise<{ etag: string }> {
    const operation = 'setOrganizationLogoInternal';
    const options: InternalRequestInit = { idempotent: false, ...ifMatchHeader(ifMatch) };
    const response = await answered(
      operation,
      this.routes.setOrganizationLogoInternal({ uploadId }, options),
    );
    return logoEtag(operation, response);
  }

  /** Clears the current organization's logo once and returns Organization's current ETag. */
  public async deleteOrganizationLogo(ifMatch: string | undefined): Promise<{ etag: string }> {
    const operation = 'deleteOrganizationLogoInternal';
    const options: InternalRequestInit = { idempotent: false, ...ifMatchHeader(ifMatch) };
    const response = await answered(operation, this.routes.deleteOrganizationLogoInternal(options));
    return logoEtag(operation, response);
  }

  /**
   * Method updateOrganization
   *
   * @description
   * `PATCH /internal/v1/organization`, with the `If-Match` of the public request relayed.
   *
   * @param {OrganizationPatch} patch - JSON Merge Patch of the organization.
   * @param {string | undefined} ifMatch - `If-Match` of the public request.
   * @returns {Promise<Organization>} The organization after the change.
   */
  public async updateOrganization(
    patch: OrganizationPatch,
    ifMatch: string | undefined,
  ): Promise<Organization> {
    return expectBody(
      'updateOrganizationInternal',
      await answered(
        'updateOrganizationInternal',
        this.routes.updateOrganizationInternal(patch, ifMatchHeader(ifMatch)),
      ),
      200,
      UpdateOrganizationInternalResponse,
    );
  }

  /**
   * Method listMembers
   *
   * @description
   * `GET /internal/v1/members`: the members of the organization of the context.
   *
   * @param {ListMembersInternalParams} query - Cursor, page size, search and roles.
   * @returns {Promise<MemberPage>} One page of members, with the totals.
   */
  public async listMembers(query: ListMembersInternalParams): Promise<MemberPage> {
    return expectBody(
      'listMembersInternal',
      await answered('listMembersInternal', this.routes.listMembersInternal(query)),
      200,
      ListMembersInternalResponse,
    );
  }

  /** Reads members with a JSON query and retries transient failures. */
  public async queryListMembers(body: ListMembersQuery): Promise<MemberPage> {
    const operation = 'queryListMembersInternal';
    const options: InternalRequestInit = { idempotent: true };
    return expectBody(
      operation,
      await answered(
        operation,
        this.routes.queryListMembersInternal(QueryListMembersInternalBody.parse(body), options),
      ),
      200,
      QueryListMembersInternalResponse,
    );
  }

  /**
   * Method getMember
   *
   * @description
   * `GET /internal/v1/members/{memberId}`.
   *
   * @param {string} memberId - Id of the membership.
   * @returns {Promise<Member>} The member.
   */
  public async getMember(memberId: string): Promise<Member> {
    return expectBody(
      'getMemberInternal',
      await answered('getMemberInternal', this.routes.getMemberInternal(memberId)),
      200,
      GetMemberInternalResponse,
    );
  }

  /**
   * Method changeMemberRole
   *
   * @description
   * `PATCH /internal/v1/members/{memberId}`, with the `If-Match` of the public request relayed.
   *
   * @param {string} memberId - Id of the membership.
   * @param {MemberPatch} patch - The new role.
   * @param {string | undefined} ifMatch - `If-Match` of the public request.
   * @returns {Promise<Member>} The member with its role.
   */
  public async changeMemberRole(
    memberId: string,
    patch: MemberPatch,
    ifMatch: string | undefined,
  ): Promise<Member> {
    return expectBody(
      'changeMemberRoleInternal',
      await answered(
        'changeMemberRoleInternal',
        this.routes.changeMemberRoleInternal(memberId, patch, ifMatchHeader(ifMatch)),
      ),
      200,
      ChangeMemberRoleInternalResponse,
    );
  }

  /**
   * Method removeMember
   *
   * @description
   * `DELETE /internal/v1/members/{memberId}`, never retried: unlike the other `DELETE` calls, a
   * second removal answers `404 member.not-found` in the contract, so a retry after a removal
   * that succeeded would turn it into an error.
   *
   * @param {string} memberId - Id of the membership.
   * @returns {Promise<void>} Resolves once the member is removed.
   */
  public async removeMember(memberId: string): Promise<void> {
    const options: InternalRequestInit = { idempotent: false };
    expectStatus(
      'removeMemberInternal',
      await answered('removeMemberInternal', this.routes.removeMemberInternal(memberId, options)),
      204,
    );
  }

  /**
   * Method inviteMembers
   *
   * @description
   * `POST /internal/v1/invitations`.
   *
   * @param {InvitationBatch} batch - Addresses and their role.
   * @returns {Promise<InvitationBatchResult>} The outcome of each distinct address.
   */
  public async inviteMembers(batch: InvitationBatch): Promise<InvitationBatchResult> {
    return expectBody(
      'inviteMembersInternal',
      await answered('inviteMembersInternal', this.routes.inviteMembersInternal(batch)),
      200,
      InviteMembersInternalResponse,
    );
  }

  /**
   * Method inviteMembersKeyed
   *
   * @description
   * `POST /internal/v1/invitation-batches`, with the `Idempotency-Key` of the public request
   * relayed unchanged: organization-service stores the key with the batch and replays its `200`
   * for an equivalent body (`422 idempotency.key-reused` for another body,
   * `409 idempotency.request-in-progress` while the first is running). The key never goes to
   * `POST /internal/v1/invitations`, so a rollback to a release without replay support can never
   * run a keyed retry as a fresh batch.
   *
   * - A `404` whose code is not `organization.not-found` comes from a release that does not serve
   *   the route yet: `503 upstream.unavailable` with `Retry-After` (`routeNotServed`). Nothing ran.
   * - The call is retried once after a connection error or a `503`, like an idempotent one: the
   *   key makes a repeat replay or wait, never send twice. It has the ordinary deadline of the
   *   internal HTTP client.
   *
   * @param {InvitationBatch} batch - Addresses and their role.
   * @param {string} idempotencyKey - `Idempotency-Key` of the public request, 1 to 255 characters.
   * @returns {Promise<InvitationBatchResult>} The outcome of each distinct address.
   * @throws {ProblemException} 503 `upstream.unavailable` with a retry delay when the route is
   *   not served, or the problem of the internal HTTP client.
   */
  public async inviteMembersKeyed(
    batch: InvitationBatch,
    idempotencyKey: string,
  ): Promise<InvitationBatchResult> {
    const operation = 'inviteMembersKeyedInternal';
    const options: InternalRequestInit = {
      idempotent: true,
      headers: { 'Idempotency-Key': idempotencyKey },
    };
    const response = await servedBy(
      operation,
      ['organization.not-found'],
      this.routes.inviteMembersKeyedInternal(batch, options),
    );
    return expectBody(operation, response, 200, InviteMembersKeyedInternalResponse);
  }

  /**
   * Method getInvitation
   *
   * @description
   * `GET /internal/v1/invitations/{invitationId}`: an invitation of the organization of the
   * context in any state. organization-service decides who may read it (owner and admins).
   *
   * @param {string} invitationId - Id of the invitation.
   * @returns {Promise<InvitationState>} The invitation and its current state.
   */
  public async getInvitation(invitationId: string): Promise<InvitationState> {
    const operation = 'getInvitationInternal';
    return expectBody(
      operation,
      await answered(operation, this.routes.getInvitationInternal(invitationId)),
      200,
      GetInvitationInternalResponse,
    );
  }

  /**
   * Method listInvitations
   *
   * @description
   * `GET /internal/v1/invitations`: the pending invitations of the organization of the context.
   *
   * @param {ListInvitationsInternalParams} page - Cursor and page size.
   * @returns {Promise<InvitationPage>} One page of invitations, with their total.
   */
  public async listInvitations(page: ListInvitationsInternalParams): Promise<InvitationPage> {
    return expectBody(
      'listInvitationsInternal',
      await answered('listInvitationsInternal', this.routes.listInvitationsInternal(page)),
      200,
      ListInvitationsInternalResponse,
    );
  }

  /**
   * Method revokeInvitation
   *
   * @description
   * `DELETE /internal/v1/invitations/{invitationId}`.
   *
   * @param {string} invitationId - Id of the invitation.
   * @returns {Promise<void>} Resolves once the invitation is revoked, or was already.
   */
  public async revokeInvitation(invitationId: string): Promise<void> {
    expectStatus(
      'revokeInvitationInternal',
      await answered(
        'revokeInvitationInternal',
        this.routes.revokeInvitationInternal(invitationId),
      ),
      204,
    );
  }

  /**
   * Method resendInvitation
   *
   * @description
   * `POST /internal/v1/invitations/{invitationId}/resend`.
   *
   * @param {string} invitationId - Id of the invitation.
   * @returns {Promise<Invitation>} The invitation, with its new expiry.
   */
  public async resendInvitation(invitationId: string): Promise<Invitation> {
    return expectBody(
      'resendInvitationInternal',
      await answered(
        'resendInvitationInternal',
        this.routes.resendInvitationInternal(invitationId, EMPTY_REQUEST),
      ),
      200,
      ResendInvitationInternalResponse,
    );
  }

  /**
   * Method listReceivedInvitations
   *
   * @description
   * `GET /internal/v1/users/{userId}/invitations`.
   *
   * @param {string} userId - Id of the user of the context, as the introspection returned it.
   * @param {ListReceivedInvitationsInternalParams} page - Cursor and page size.
   * @returns {Promise<ReceivedInvitationPage>} One page of invitations addressed to the user.
   */
  public async listReceivedInvitations(
    userId: string,
    page: ListReceivedInvitationsInternalParams,
  ): Promise<ReceivedInvitationPage> {
    return expectBody(
      'listReceivedInvitationsInternal',
      await answered(
        'listReceivedInvitationsInternal',
        this.routes.listReceivedInvitationsInternal(userId, page),
      ),
      200,
      ListReceivedInvitationsInternalResponse,
    );
  }

  /**
   * Method acceptInvitation
   *
   * @description
   * `POST /internal/v1/users/{userId}/invitations/{invitationId}/accept`.
   *
   * @param {string} userId - Id of the user of the context, as the introspection returned it.
   * @param {string} invitationId - Id of the invitation.
   * @returns {Promise<MyOrganization>} The organization joined.
   */
  public async acceptInvitation(userId: string, invitationId: string): Promise<MyOrganization> {
    return expectBody(
      'acceptInvitationInternal',
      await answered(
        'acceptInvitationInternal',
        this.routes.acceptInvitationInternal(userId, invitationId, EMPTY_REQUEST),
      ),
      200,
      AcceptInvitationInternalResponse,
    );
  }

  /**
   * Method refuseInvitation
   *
   * @description
   * `POST /internal/v1/users/{userId}/invitations/{invitationId}/refuse`.
   *
   * @param {string} userId - Id of the user of the context, as the introspection returned it.
   * @param {string} invitationId - Id of the invitation.
   * @returns {Promise<void>} Resolves once the invitation is refused.
   */
  public async refuseInvitation(userId: string, invitationId: string): Promise<void> {
    expectStatus(
      'refuseInvitationInternal',
      await answered(
        'refuseInvitationInternal',
        this.routes.refuseInvitationInternal(userId, invitationId, EMPTY_REQUEST),
      ),
      204,
    );
  }

  /**
   * Reads one page of the audit log of the organization of the context:
   * `GET /internal/v1/audit-log`, with the filters and the cursor relayed unchanged (the
   * categories comma-separated). Retried once like any read.
   */
  public async listAuditLog(query: ListAuditLogInternalParams): Promise<AuditEntryPage> {
    const operation = 'listAuditLogInternal';
    const response = await servedBy(
      operation,
      ['organization.not-found'],
      this.routes.listAuditLogInternal(query),
    );
    const page = expectBody(operation, response, 200, ListAuditLogInternalResponse);
    expectPrivateNoStore(operation, response.headers);
    return page;
  }

  /**
   * Opens the CSV export of the audit log of the organization of the context:
   * `GET /internal/v1/audit-log/export` with the filters relayed. organization-service refuses
   * before the first byte (`422 audit-log.export-row-limit-reached` among them), so every problem
   * is thrown before this resolves; the body is then read as it comes, within the time left to the
   * request (120 seconds at most). The status, `Content-Type`, `Cache-Control` and the safe
   * `Content-Disposition` are checked first.
   */
  public async openAuditLogExport(
    query: ExportAuditLogInternalParams,
    signal?: AbortSignal,
  ): Promise<AuditLogExport> {
    const operation = 'exportAuditLogInternal';
    const init: InternalRequestInit = {
      method: 'GET',
      headers: { Accept: 'text/csv' },
      streamTimeoutMs: AUDIT_LOG_EXPORT_TIMEOUT_MS,
      ...(signal === undefined ? {} : { signal }),
    };
    const response = await servedBy(
      operation,
      ['organization.not-found'],
      this.fetchRelayed(this.routes.getExportAuditLogInternalUrl(query), init),
    );
    const filename = CSV_ATTACHMENT.exec(response.headers.get('Content-Disposition') ?? '')?.[1];
    const contentType = response.headers.get('Content-Type')?.trim() ?? '';
    if (
      response.status !== 200 ||
      response.body === null ||
      filename === undefined ||
      !CSV_CONTENT_TYPE.test(contentType) ||
      response.headers.get('Cache-Control')?.trim().toLowerCase() !== PRIVATE_NO_STORE
    ) {
      void response.body?.cancel().catch(() => undefined);
      throw outsideContract(ORGANIZATION_SERVICE, operation, 'an unexpected export response');
    }
    return { filename, content: readCsvBody(response.body, ORGANIZATION_SERVICE, operation) };
  }

  /**
   * Reads the invitation link of the organization of the context, with its token:
   * `GET /internal/v1/organization/invitation-link`.
   */
  public async getInvitationLink(): Promise<InvitationLink> {
    const operation = 'getInvitationLinkInternal';
    const response = await servedBy(
      operation,
      ['invitation-link.not-found', 'organization.not-found'],
      this.routes.getInvitationLinkInternal(),
    );
    const link = expectBody(operation, response, 200, GetInvitationLinkInternalResponse);
    expectPrivateNoStore(operation, response.headers);
    return link;
  }

  /**
   * Creates the invitation link of the organization of the context, replacing any previous one:
   * `POST /internal/v1/organization/invitation-link` with the `Idempotency-Key` relayed unchanged.
   * Retried once after a connection error or a `503`: the key makes a repeat replay the original
   * answer, never rotate the token again.
   */
  public async createInvitationLink(
    creation: InvitationLinkCreation,
    idempotencyKey: string,
  ): Promise<InvitationLink> {
    const operation = 'createInvitationLinkInternal';
    const options: InternalRequestInit = {
      idempotent: true,
      headers: { 'Idempotency-Key': idempotencyKey },
    };
    const response = await servedBy(
      operation,
      ['organization.not-found'],
      this.routes.createInvitationLinkInternal(creation, options),
    );
    const link = expectBody(operation, response, 201, CreateInvitationLinkInternalResponse);
    expectPrivateNoStore(operation, response.headers);
    return link;
  }

  /**
   * Disables the invitation link of the organization of the context:
   * `DELETE /internal/v1/organization/invitation-link`. Never retried, although it is a `DELETE`:
   * it acts on whatever link is current, so a repeat after a disabling whose answer was lost could
   * disable a link created in between.
   */
  public async disableInvitationLink(): Promise<void> {
    const operation = 'disableInvitationLinkInternal';
    const options: InternalRequestInit = { idempotent: false };
    expectStatus(
      operation,
      await servedBy(
        operation,
        ['organization.not-found'],
        this.routes.disableInvitationLinkInternal(options),
      ),
      204,
    );
  }

  /**
   * Gives the invitation link of the organization of the context a new token:
   * `POST /internal/v1/organization/invitation-link/regenerate` with the `Idempotency-Key`
   * relayed unchanged, retried once like the creation.
   */
  public async regenerateInvitationLink(idempotencyKey: string): Promise<InvitationLink> {
    const operation = 'regenerateInvitationLinkInternal';
    const options: InternalRequestInit = {
      idempotent: true,
      headers: { 'Idempotency-Key': idempotencyKey },
    };
    const response = await servedBy(
      operation,
      ['invitation-link.not-found', 'organization.not-found'],
      this.routes.regenerateInvitationLinkInternal(EMPTY_REQUEST, options),
    );
    const link = expectBody(operation, response, 200, RegenerateInvitationLinkInternalResponse);
    expectPrivateNoStore(operation, response.headers);
    return link;
  }

  /**
   * Reads the organization of an invitation link token without using it:
   * `POST /internal/v1/invitation-links/inspection` as the actor `anonymous`, whatever session
   * came along. A read, retried once. The token travels in the body only.
   */
  public async inspectInvitationLink(token: string): Promise<InvitationLinkPreview> {
    const operation = 'inspectInvitationLinkInternal';
    const options: InternalRequestInit = { ...anonymousClaims(), idempotent: true };
    return expectBody(
      operation,
      await servedBy(
        operation,
        ['invitation-link.not-found'],
        this.routes.inspectInvitationLinkInternal({ token }, options),
      ),
      200,
      InspectInvitationLinkInternalResponse,
    );
  }

  /**
   * Makes the user of the context a member with an invitation link:
   * `POST /internal/v1/users/{userId}/invitation-links/acceptance`, signed for the user without an
   * organization (`accountClaims`). Not retried.
   */
  public async acceptInvitationLink(userId: string, token: string): Promise<MyOrganization> {
    const operation = 'acceptInvitationLinkInternal';
    const options: InternalRequestInit = { ...accountClaims(operation), idempotent: false };
    return expectBody(
      operation,
      await servedBy(
        operation,
        ['invitation-link.not-found', 'user.not-synchronized', 'user.not-found'],
        this.routes.acceptInvitationLinkInternal(userId, { token }, options),
      ),
      200,
      AcceptInvitationLinkInternalResponse,
    );
  }

  /**
   * Reads the pending or expired transfer of ownership of the organization of the context:
   * `GET /internal/v1/organization/ownership-transfer`.
   */
  public async getOwnershipTransfer(): Promise<OwnershipTransfer> {
    const operation = 'getOwnershipTransferInternal';
    return expectBody(
      operation,
      await servedBy(
        operation,
        ['ownership-transfer.not-found', 'organization.not-found'],
        this.routes.getOwnershipTransferInternal(),
      ),
      200,
      GetOwnershipTransferInternalResponse,
    );
  }

  /**
   * Asks a member to become the owner of the organization of the context:
   * `POST /internal/v1/organization/ownership-transfer`, with the `Idempotency-Key` and the
   * `If-Match` of the public request relayed unchanged. Retried once after a connection error or
   * a `503`: the key replays the original `201` instead of replacing the transfer it created.
   */
  public async requestOwnershipTransfer(
    request: OwnershipTransferRequest,
    idempotencyKey: string,
    ifMatch: string | undefined,
  ): Promise<OwnershipTransfer> {
    const operation = 'requestOwnershipTransferInternal';
    const options: InternalRequestInit = {
      idempotent: true,
      headers: {
        'Idempotency-Key': idempotencyKey,
        ...(ifMatch === undefined ? {} : { 'If-Match': ifMatch }),
      },
    };
    return expectBody(
      operation,
      await servedBy(
        operation,
        ['member.not-found', 'organization.not-found'],
        this.routes.requestOwnershipTransferInternal(request, options),
      ),
      201,
      RequestOwnershipTransferInternalResponse,
    );
  }

  /**
   * Cancels the pending transfer of ownership of the organization of the context:
   * `DELETE /internal/v1/organization/ownership-transfer`. Never retried, although it is a
   * `DELETE`: it acts on whatever transfer is pending, so a repeat after a cancellation whose
   * answer was lost could cancel a transfer requested in between.
   */
  public async cancelOwnershipTransfer(): Promise<void> {
    const operation = 'cancelOwnershipTransferInternal';
    const options: InternalRequestInit = { idempotent: false };
    expectStatus(
      operation,
      await servedBy(
        operation,
        ['organization.not-found'],
        this.routes.cancelOwnershipTransferInternal(options),
      ),
      204,
    );
  }

  /**
   * Lists the pending transfers of ownership proposed to the user of the context, across
   * organizations: `GET /internal/v1/users/{userId}/ownership-transfers`, signed for the user
   * without an organization (`accountClaims`).
   */
  public async listReceivedOwnershipTransfers(
    userId: string,
    page: ListReceivedOwnershipTransfersInternalParams,
  ): Promise<ReceivedOwnershipTransferPage> {
    const operation = 'listReceivedOwnershipTransfersInternal';
    return expectBody(
      operation,
      await servedBy(
        operation,
        ['user.not-found'],
        this.routes.listReceivedOwnershipTransfersInternal(userId, page, accountClaims(operation)),
      ),
      200,
      ListReceivedOwnershipTransfersInternalResponse,
    );
  }

  /**
   * Makes the user of the context the owner:
   * `POST /internal/v1/users/{userId}/ownership-transfers/{transferId}/accept`, signed for the
   * user without an organization (`accountClaims`). Not retried: a second acceptance answers
   * `409 ownership-transfer.not-pending`.
   */
  public async acceptOwnershipTransfer(
    userId: string,
    transferId: string,
  ): Promise<OwnershipTransfer> {
    const operation = 'acceptOwnershipTransferInternal';
    const options: InternalRequestInit = { ...accountClaims(operation), idempotent: false };
    return expectBody(
      operation,
      await servedBy(
        operation,
        ['ownership-transfer.not-found', 'user.not-found'],
        this.routes.acceptOwnershipTransferInternal(userId, transferId, EMPTY_REQUEST, options),
      ),
      200,
      AcceptOwnershipTransferInternalResponse,
    );
  }

  /**
   * Declines a transfer of ownership proposed to the user of the context:
   * `POST /internal/v1/users/{userId}/ownership-transfers/{transferId}/decline`, signed for the
   * user without an organization (`accountClaims`). Not retried.
   */
  public async declineOwnershipTransfer(userId: string, transferId: string): Promise<void> {
    const operation = 'declineOwnershipTransferInternal';
    const options: InternalRequestInit = { ...accountClaims(operation), idempotent: false };
    expectStatus(
      operation,
      await servedBy(
        operation,
        ['ownership-transfer.not-found', 'user.not-found'],
        this.routes.declineOwnershipTransferInternal(userId, transferId, EMPTY_REQUEST, options),
      ),
      204,
    );
  }

  /**
   * Counts the members and guests who lose access when the organization of the context is
   * deleted: `GET /internal/v1/organization/deletion-impact`, which checks the owner first. A
   * read, retried once; the answer must carry `Cache-Control: private, no-store`.
   */
  public async getOrganizationDeletionImpact(): Promise<OrganizationMemberCounts> {
    const operation = 'getOrganizationDeletionImpactInternal';
    const response = await servedBy(
      operation,
      ['organization.not-found'],
      this.routes.getOrganizationDeletionImpactInternal(),
    );
    const counts = expectBody(
      operation,
      response,
      200,
      GetOrganizationDeletionImpactInternalResponse,
    );
    expectPrivateNoStore(operation, response.headers);
    return counts;
  }

  /**
   * Schedules the deletion of the organization of the context:
   * `POST /internal/v1/organization/deletion`, with the `Idempotency-Key` and the `If-Match` of
   * the public request relayed unchanged. Never retried: a repeat after a lost answer would find
   * the organization already out of every context, so the web application reads the pending
   * deletions instead (the "Retries" of the public operation).
   */
  public async scheduleOrganizationDeletion(
    request: OrganizationDeletionRequest,
    idempotencyKey: string,
    ifMatch: string | undefined,
  ): Promise<OrganizationDeletionScheduled> {
    const operation = 'scheduleOrganizationDeletionInternal';
    const options: InternalRequestInit = {
      idempotent: false,
      headers: {
        'Idempotency-Key': idempotencyKey,
        ...(ifMatch === undefined ? {} : { 'If-Match': ifMatch }),
      },
    };
    return expectBody(
      operation,
      await servedBy(
        operation,
        ['organization.not-found'],
        this.routes.scheduleOrganizationDeletionInternal(request, options),
      ),
      202,
      ScheduleOrganizationDeletionInternalResponse,
    );
  }

  /**
   * Lists the pending deletions of the organizations the user of the context owns:
   * `GET /internal/v1/users/{userId}/organization-deletions`, signed for the user without an
   * organization (`accountClaims`). A read, retried once.
   */
  public async listOwnedOrganizationDeletions(
    userId: string,
    page: ListOwnedOrganizationDeletionsInternalParams,
  ): Promise<OwnedOrganizationDeletionPage> {
    const operation = 'listOwnedOrganizationDeletionsInternal';
    return expectBody(
      operation,
      await servedBy(
        operation,
        ['user.not-found'],
        this.routes.listOwnedOrganizationDeletionsInternal(userId, page, accountClaims(operation)),
      ),
      200,
      ListOwnedOrganizationDeletionsInternalResponse,
    );
  }

  /**
   * Cancels a pending deletion of an organization the user of the context owns:
   * `POST /internal/v1/users/{userId}/organization-deletions/{deletionId}/cancellation`, signed
   * for the user without an organization (`accountClaims`). Never retried: a repeat after a
   * cancellation whose answer was lost answers `404 organization-deletion.not-found`.
   */
  public async cancelOrganizationDeletion(userId: string, deletionId: string): Promise<void> {
    const operation = 'cancelOrganizationDeletionInternal';
    const options: InternalRequestInit = { ...accountClaims(operation), idempotent: false };
    expectStatus(
      operation,
      await servedBy(
        operation,
        ['organization-deletion.not-found', 'user.not-found'],
        this.routes.cancelOrganizationDeletionInternal(userId, deletionId, EMPTY_REQUEST, options),
      ),
      204,
    );
  }
  // #endregion
}
