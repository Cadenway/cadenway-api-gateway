import {
  InternalHttpClient,
  InternalTokenSigner,
  InternalTokenVerifier,
  runWithOrganizationContext,
} from '@cadenway/nest-common';
import type {
  Ed25519PrivateJwk,
  InternalPrincipal,
  OrganizationContext,
} from '@cadenway/nest-common';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { ATELIER_NORD_ID, CAMILLE } from '../../tests/support/fake-identity.js';
import { GATEWAY_ISSUER, generateSigningKeys } from '../../tests/support/test-environment.js';
import { RetryableProblemException } from '../problems/upstream-answer.js';
import { BILLING_SERVICE, BillingServiceClient } from './billing-service.client.js';

const context: OrganizationContext = {
  organizationId: ATELIER_NORD_ID,
  actor: { type: 'user', id: CAMILLE.id },
  role: 'owner',
  scopes: [],
};
const subscription = {
  plan: 'free',
  seats: { used: 3, limit: 5 },
  guestCount: 1,
  storage: { attachmentBytesUsed: 120_000_000, limitBytes: 2_000_000_000 },
};
const headers = { 'Cache-Control': 'private, no-store' };

describe('BillingServiceClient', () => {
  let signer: InternalTokenSigner;
  let verifier: InternalTokenVerifier;
  let answer: Response;
  let calls: { url: string; init?: RequestInit }[];
  let client: BillingServiceClient;

  beforeAll(async () => {
    const keys = generateSigningKeys();
    signer = await InternalTokenSigner.create({
      issuer: GATEWAY_ISSUER,
      privateJwk: JSON.parse(keys.privateJwk) as Ed25519PrivateJwk,
    });
    verifier = await InternalTokenVerifier.create({
      audience: BILLING_SERVICE,
      trustedIssuers: { [GATEWAY_ISSUER]: [keys.publicJwk] },
    });
  });

  beforeEach(() => {
    calls = [];
    answer = Response.json(subscription, { headers });
    client = new BillingServiceClient(
      new InternalHttpClient({
        service: BILLING_SERVICE,
        baseUrl: 'http://billing-service.test',
        signer,
        allowedUnavailableProblemCodes: ['billing.unavailable'],
        fetch: (input, init) => {
          calls.push({ url: input instanceof Request ? input.url : input.toString(), init });
          return Promise.resolve(answer.clone());
        },
      }),
    );
  });

  it('forwards the current user and organization with a signed subscription read', async () => {
    await expect(
      runWithOrganizationContext(context, () => client.getSubscription()),
    ).resolves.toEqual(subscription);
    expect(calls[0]?.url).toBe('http://billing-service.test/internal/v1/billing/subscription');
    expect(new Headers(calls[0]?.init?.headers).get('Authorization')).toMatch(/^Bearer /u);
  });

  it('forwards Checkout once with the same key and the signed user context', async () => {
    answer = Response.json({ url: 'https://checkout.stripe.com/session/test' }, { headers });
    await expect(
      runWithOrganizationContext(context, () =>
        client.startCheckout({ plan: 'team' }, 'checkout-key'),
      ),
    ).resolves.toEqual({ url: 'https://checkout.stripe.com/session/test' });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('http://billing-service.test/internal/v1/billing/checkout');
    expect(calls[0]?.init?.method).toBe('POST');
    expect(calls[0]?.init?.body).toBe('{"plan":"team"}');
    const sent = new Headers(calls[0]?.init?.headers);
    expect(sent.get('Idempotency-Key')).toBe('checkout-key');
    const principal = await verifier.verify(
      (sent.get('Authorization') ?? '').replace(/^Bearer /u, ''),
    );
    expect(principal).toMatchObject({
      actor: context.actor,
      organizationId: context.organizationId,
    });
  });

  it('does not retry a failed Checkout request even with an idempotency key', async () => {
    answer = Response.json(
      { type: 'about:blank', title: 'Unavailable', status: 503, code: 'billing.unavailable' },
      { status: 503, headers: { ...headers, 'Content-Type': 'application/problem+json' } },
    );
    await expect(
      runWithOrganizationContext(context, () =>
        client.startCheckout({ plan: 'team' }, 'checkout-key'),
      ),
    ).rejects.toMatchObject({ problem: { status: 503, code: 'billing.unavailable' } });
    expect(calls).toHaveLength(1);
  });

  it('preserves a Checkout conflict without retrying the request', async () => {
    answer = Response.json(
      { type: 'about:blank', title: 'Conflict', status: 409, code: 'billing.checkout-in-progress' },
      { status: 409, headers: { ...headers, 'Content-Type': 'application/problem+json' } },
    );
    await expect(
      runWithOrganizationContext(context, () =>
        client.startCheckout({ plan: 'team' }, 'checkout-key'),
      ),
    ).rejects.toMatchObject({ problem: { status: 409, code: 'billing.checkout-in-progress' } });
    expect(calls).toHaveLength(1);
  });

  it('validates and forwards bounded invoice pagination for the current tenant', async () => {
    const page = { items: [], nextCursor: 'next-page' };
    answer = Response.json({ ...page, internalOnly: 'hidden' }, { headers });
    await expect(
      runWithOrganizationContext(context, () =>
        client.listInvoices({ cursor: 'previous', limit: 10 }),
      ),
    ).resolves.toEqual(page);
    expect(calls[0]?.url).toBe(
      'http://billing-service.test/internal/v1/billing/invoices?cursor=previous&limit=10',
    );
    const sent = new Headers(calls[0]?.init?.headers);
    const principal = await verifier.verify(
      (sent.get('Authorization') ?? '').replace(/^Bearer /u, ''),
    );
    expect(principal).toMatchObject({
      actor: context.actor,
      organizationId: context.organizationId,
    });
  });

  it('rejects invoice pages with invalid fields or an excessive decoded body', async () => {
    answer = Response.json({ items: [{ number: 'FAC-1' }], nextCursor: null }, { headers });
    await expect(
      runWithOrganizationContext(context, () => client.listInvoices({})),
    ).rejects.toMatchObject({ problem: { status: 503, code: 'upstream.failed' } });
    answer = new Response('x'.repeat(256 * 1024 + 1), {
      headers: { ...headers, 'Content-Type': 'application/json' },
    });
    await expect(
      runWithOrganizationContext(context, () => client.listInvoices({})),
    ).rejects.toMatchObject({ problem: { status: 503, code: 'upstream.failed' } });
  });

  it('rejects malformed bodies and a missing private cache policy', async () => {
    answer = Response.json({ ...subscription, seats: { used: -1, limit: 5 } }, { headers });
    await expect(
      runWithOrganizationContext(context, () => client.getSubscription()),
    ).rejects.toMatchObject({
      problem: { status: 503, code: 'upstream.failed' },
    });

    answer = Response.json(subscription);
    await expect(
      runWithOrganizationContext(context, () => client.getSubscription()),
    ).rejects.toMatchObject({
      problem: { status: 503, code: 'upstream.failed' },
    });
  });

  it('bounds decoded response bytes', async () => {
    answer = new Response('x'.repeat(16 * 1024 + 1), {
      headers: { ...headers, 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' },
    });
    await expect(
      runWithOrganizationContext(context, () => client.getSubscription()),
    ).rejects.toMatchObject({
      problem: { status: 503, code: 'upstream.failed' },
    });
  });

  it('preserves the documented unavailable billing baseline', async () => {
    answer = Response.json(
      { type: 'about:blank', title: 'Unavailable', status: 503, code: 'billing.unavailable' },
      { status: 503, headers: { ...headers, 'Content-Type': 'application/problem+json' } },
    );
    await expect(
      runWithOrganizationContext(context, () => client.getSubscription()),
    ).rejects.toMatchObject({
      problem: { status: 503, code: 'billing.unavailable' },
    });
  });

  describe('subscription details and changes', () => {
    const seatChange = {
      version: 8,
      seats: { used: 18, limit: 27, quantity: 27 },
      scheduledSeatChange: null,
    };
    const unavailable = (): Response =>
      Response.json(
        { type: 'about:blank', title: 'Unavailable', status: 503, code: 'billing.unavailable' },
        { status: 503, headers: { ...headers, 'Content-Type': 'application/problem+json' } },
      );

    it('sends a seat change once with If-Match and the key and returns the version ETag', async () => {
      answer = Response.json(seatChange, { headers: { ...headers, ETag: '"8"' } });
      await expect(
        runWithOrganizationContext(context, () =>
          client.updateSeats({ quantity: 27 }, { ifMatch: '"7"', idempotencyKey: 'seats-1' }),
        ),
      ).resolves.toEqual({ body: seatChange, etag: '"8"' });
      expect(calls).toHaveLength(1);
      expect(calls[0]?.url).toBe(
        'http://billing-service.test/internal/v1/billing/subscription/seats',
      );
      expect(calls[0]?.init?.method).toBe('PUT');
      expect(calls[0]?.init?.body).toBe('{"quantity":27}');
      const sent = new Headers(calls[0]?.init?.headers);
      expect(sent.get('If-Match')).toBe('"7"');
      expect(sent.get('Idempotency-Key')).toBe('seats-1');
      const principal = await verifier.verify(
        (sent.get('Authorization') ?? '').replace(/^Bearer /u, ''),
      );
      expect(principal).toMatchObject({ actor: context.actor, organizationId: ATELIER_NORD_ID });
    });

    it.each([
      ['without an ETag', {}],
      ['with an ETag that is not the body version', { ETag: '"9"' }],
      ['with a weak ETag', { ETag: 'W/"8"' }],
    ])('rejects a seat change answered %s', async (_case, extra) => {
      answer = Response.json(seatChange, { headers: { ...headers, ...extra } });
      await expect(
        runWithOrganizationContext(context, () =>
          client.updateSeats({ quantity: 27 }, { ifMatch: '"7"', idempotencyKey: 'seats-1' }),
        ),
      ).rejects.toMatchObject({ problem: { status: 503, code: 'upstream.failed' } });
    });

    it('never retries a subscription write, even a DELETE', async () => {
      const write = { ifMatch: '"7"', idempotencyKey: 'cancel-1' };
      const writes: readonly (() => Promise<unknown>)[] = [
        () => client.cancelSeatChange(write),
        () => client.cancelPlanChange(write),
        () => client.schedulePlanChange({ plan: 'free' }, write),
        () => client.openPortal({}),
        () => client.submitSalesRequest({}, 'sales-1'),
      ];
      for (const send of writes) {
        calls = [];
        answer = unavailable();
        await expect(runWithOrganizationContext(context, send)).rejects.toMatchObject({
          problem: { status: 503, code: 'billing.unavailable' },
        });
        expect(calls).toHaveLength(1);
      }
    });

    it('retries a failed details read once', async () => {
      answer = unavailable();
      await expect(
        runWithOrganizationContext(context, () => client.getSubscriptionDetails()),
      ).rejects.toMatchObject({ problem: { status: 503, code: 'billing.unavailable' } });
      expect(calls).toHaveLength(2);
    });

    it('reads the 204 cancellation ETag', async () => {
      answer = new Response(null, { status: 204, headers: { ...headers, ETag: '"10"' } });
      await expect(
        runWithOrganizationContext(context, () =>
          client.cancelPlanChange({ ifMatch: '"9"', idempotencyKey: 'keep-team' }),
        ),
      ).resolves.toEqual({ etag: '"10"' });
      expect(calls[0]?.init?.method).toBe('DELETE');
      expect(calls[0]?.url).toBe(
        'http://billing-service.test/internal/v1/billing/subscription/scheduled-plan-change',
      );
    });

    it('relays a version mismatch with its details', async () => {
      answer = Response.json(
        {
          type: 'about:blank',
          title: 'Mismatch',
          status: 412,
          code: 'request.version-mismatch',
          details: { version: 9 },
        },
        { status: 412, headers: { ...headers, 'Content-Type': 'application/problem+json' } },
      );
      await expect(
        runWithOrganizationContext(context, () =>
          client.cancelSeatChange({ ifMatch: '"7"', idempotencyKey: 'k' }),
        ),
      ).rejects.toMatchObject({
        problem: { status: 412, code: 'request.version-mismatch', details: { version: 9 } },
      });
    });

    it('reads the monthly usage counters once retried and turns an unserved route into a retryable 503', async () => {
      const usage = {
        period: { start: '2026-12-01T00:00:00Z', end: '2027-01-01T00:00:00Z' },
        apiCalls: {
          used: 48210,
          allowance: { kind: 'limited', limit: 500000 },
          measuredSince: '2026-12-01T00:00:00Z',
        },
        automationRuns: {
          used: 1250,
          allowance: { kind: 'limited', limit: 10000 },
          measuredSince: '2026-12-01T00:00:00Z',
        },
      };
      answer = Response.json(usage, { headers });
      await expect(runWithOrganizationContext(context, () => client.getUsage())).resolves.toEqual(
        usage,
      );
      expect(calls[0]?.url).toBe('http://billing-service.test/internal/v1/billing/usage');

      calls = [];
      answer = unavailable();
      await expect(
        runWithOrganizationContext(context, () => client.getUsage()),
      ).rejects.toMatchObject({ problem: { status: 503, code: 'billing.unavailable' } });
      expect(calls).toHaveLength(2);

      answer = Response.json(
        { type: 'about:blank', title: 'Not Found', status: 404, code: 'http.not-found' },
        { status: 404, headers: { 'Content-Type': 'application/problem+json' } },
      );
      const failure = await runWithOrganizationContext(context, () => client.getUsage()).catch(
        (error: unknown) => error,
      );
      expect(failure).toBeInstanceOf(RetryableProblemException);
      expect(failure).toMatchObject({
        retryAfterSeconds: 10,
        problem: { status: 503, code: 'upstream.unavailable' },
      });
    });

    it('turns a route the serving release lacks into a retryable 503', async () => {
      answer = Response.json(
        { type: 'about:blank', title: 'Not Found', status: 404, code: 'http.not-found' },
        { status: 404, headers: { 'Content-Type': 'application/problem+json' } },
      );
      const failure = await runWithOrganizationContext(context, () =>
        client.openPortal({ flow: 'overview' }),
      ).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(RetryableProblemException);
      expect(failure).toMatchObject({
        retryAfterSeconds: 10,
        problem: {
          status: 503,
          code: 'upstream.unavailable',
          details: { service: BILLING_SERVICE },
        },
      });
    });
  });

  describe('plans and sales requests', () => {
    const catalog = {
      plans: [
        {
          plan: 'team',
          availability: 'self-service',
          limits: {
            seatLimit: null,
            storageByteLimit: 100_000_000_000,
            apiCallsPerMonth: 100_000,
            automationRunsPerMonth: 10_000,
            auditLogRetentionDays: 365,
          },
          features: ['on-demand-seats'],
          prices: [
            {
              interval: 'year',
              unitAmountMinorUnits: 6000,
              monthlyUnitAmountMinorUnits: 500,
              currency: 'EUR',
              taxBehavior: 'exclusive',
            },
          ],
          defaultCheckoutInterval: 'year',
        },
      ],
    };

    it('reads the catalog under its browser-only cache policy', async () => {
      answer = Response.json(catalog, { headers: { 'Cache-Control': 'private, max-age=300' } });
      await expect(runWithOrganizationContext(context, () => client.listPlans())).resolves.toEqual(
        catalog,
      );
      expect(calls[0]?.url).toBe('http://billing-service.test/internal/v1/billing/plans');
    });

    it('rejects a catalog answered with another cache policy', async () => {
      answer = Response.json(catalog, { headers });
      await expect(
        runWithOrganizationContext(context, () => client.listPlans()),
      ).rejects.toMatchObject({ problem: { status: 503, code: 'upstream.failed' } });
    });

    it('records a sales request with its key and expects 202', async () => {
      const receipt = {
        id: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d60',
        submittedAt: '2026-11-24T10:15:00Z',
      };
      answer = Response.json(receipt, { status: 202, headers });
      await expect(
        runWithOrganizationContext(context, () =>
          client.submitSalesRequest({ plan: 'enterprise' }, 'sales-1'),
        ),
      ).resolves.toEqual(receipt);
      expect(new Headers(calls[0]?.init?.headers).get('Idempotency-Key')).toBe('sales-1');
      answer = Response.json(receipt, { headers });
      await expect(
        runWithOrganizationContext(context, () => client.submitSalesRequest({}, 'sales-2')),
      ).rejects.toMatchObject({ problem: { status: 503, code: 'upstream.failed' } });
    });

    it('forwards the chosen Checkout interval', async () => {
      answer = Response.json({ url: 'https://checkout.stripe.com/session/test' }, { headers });
      await runWithOrganizationContext(context, () =>
        client.startCheckout({ plan: 'team', interval: 'month' }, 'checkout-key'),
      );
      expect(calls[0]?.init?.body).toBe('{"plan":"team","interval":"month"}');
    });
  });

  it('relays exact Stripe bytes once with system claims even within a user context', async () => {
    answer = new Response(null, { status: 204, headers });
    const body = Buffer.from('\n{ "id": "evt_1", "description": "équipe" }\r\n');
    const signature = 't=1760000000,v1=0123456789abcdef';

    await runWithOrganizationContext(context, () =>
      client.receiveStripeWebhook({ body, signature }),
    );

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('http://billing-service.test/internal/v1/billing/webhooks/stripe');
    const requestHeaders = new Headers(calls[0]?.init?.headers);
    expect(requestHeaders.get('Stripe-Signature')).toBe(signature);
    expect(requestHeaders.get('Content-Type')).toBe('application/json');
    const sentBody = calls[0]?.init?.body;
    expect(sentBody).toBeInstanceOf(Blob);
    expect(Buffer.from(await (sentBody as Blob).arrayBuffer())).toEqual(body);
    const principal: InternalPrincipal = await verifier.verify(
      (requestHeaders.get('Authorization') ?? '').replace(/^Bearer /u, ''),
    );
    expect(principal).toMatchObject({
      issuer: GATEWAY_ISSUER,
      actor: { type: 'system', id: 'api-gateway' },
      organizationId: null,
    });
  });

  it('reads the quota status as the gateway system actor of the token organization only', async () => {
    const status = {
      period: { start: '2026-12-01T00:00:00Z', end: '2027-01-01T00:00:00Z' },
      apiCalls: { exceeded: true, retryAfterSeconds: 280800 },
      automationRuns: { exceeded: false },
    };
    const organizationId = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b31';
    answer = Response.json(status, { headers: { 'Cache-Control': 'private, max-age=60' } });

    await expect(
      runWithOrganizationContext(context, () => client.getQuotaStatus(organizationId)),
    ).resolves.toEqual(status);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('http://billing-service.test/internal/v1/billing/quota-status');
    const principal: InternalPrincipal = await verifier.verify(
      (new Headers(calls[0]?.init?.headers).get('Authorization') ?? '').replace(/^Bearer /u, ''),
    );
    expect(principal).toMatchObject({
      issuer: GATEWAY_ISSUER,
      actor: { type: 'system', id: 'api-gateway' },
      organizationId,
      role: null,
      scopes: [],
    });
  });

  it('rejects a quota status without its 60-second private cache policy', async () => {
    answer = Response.json(
      {
        period: { start: '2026-12-01T00:00:00Z', end: '2027-01-01T00:00:00Z' },
        apiCalls: { exceeded: false },
        automationRuns: { exceeded: false },
      },
      { headers },
    );

    await expect(client.getQuotaStatus(ATELIER_NORD_ID)).rejects.toMatchObject({
      problem: { status: 503, code: 'upstream.failed' },
    });
  });

  it.each([
    [400, 'billing.invalid-webhook-signature', 400, 'billing.invalid-webhook-signature'],
    [503, 'billing.unavailable', 503, 'billing.unavailable'],
  ])(
    'propagates the Billing problem %s without retrying',
    async (status, code, expectedStatus, expectedCode) => {
      answer = Response.json(
        { type: 'about:blank', title: 'Refused', status, code },
        { status, headers: { ...headers, 'Content-Type': 'application/problem+json' } },
      );
      await expect(
        client.receiveStripeWebhook({ body: Buffer.from('{}'), signature: 't=1,v1=abc' }),
      ).rejects.toMatchObject({ problem: { status: expectedStatus, code: expectedCode } });
      expect(calls).toHaveLength(1);
    },
  );

  it('rejects an acknowledged Stripe delivery without its private cache policy', async () => {
    answer = new Response(null, { status: 204 });
    await expect(
      client.receiveStripeWebhook({ body: Buffer.from('{}'), signature: 't=1,v1=abc' }),
    ).rejects.toMatchObject({ problem: { status: 503, code: 'upstream.failed' } });
    expect(calls).toHaveLength(1);
  });

  it('cancels an unexpected successful response before the generated client reads it', async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ cancel });
    const response = new Response(body, { status: 200, headers });
    const read = vi.spyOn(response, 'text');
    const transport = {
      fetch: vi.fn().mockResolvedValue(response),
    } as unknown as InternalHttpClient;
    const stripe = new BillingServiceClient(transport);

    await expect(
      stripe.receiveStripeWebhook({ body: Buffer.from('{}'), signature: 't=1,v1=abc' }),
    ).rejects.toMatchObject({ problem: { status: 503, code: 'upstream.failed' } });
    expect(read).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledOnce();
  });
});
