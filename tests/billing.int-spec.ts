import { Writable } from 'node:stream';

import { InternalTokenVerifier } from '@cadenway/nest-common';
import type { InternalPrincipal } from '@cadenway/nest-common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { delay, http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createGatewayApplication } from '../src/gateway-application.js';
import type { RequestCounter } from '../src/modules/rate-limit/application/ports/outbound/counters/requests/request-counter.port.js';
import { CountWebhookRequest } from '../src/modules/rate-limit/application/use-cases/commands/addresses/count-webhook-request/count-webhook-request.use-case.js';
import { ANONYMOUS_REQUEST_COUNTER } from '../src/modules/rate-limit/composition/tokens/addresses/anonymous-request-counter.token.js';
import { BEARER_FAILURE_COUNTER } from '../src/modules/rate-limit/composition/tokens/addresses/bearer-failure-counter.token.js';
import { REQUEST_COUNTER } from '../src/modules/rate-limit/composition/tokens/requests/request-counter.token.js';
import { ATELIER_NORD_ID, CAMILLE } from './support/fake-identity.js';
import { ATELIER_NORD } from './support/fake-organization.js';
import { expectPublicResponse } from './support/public-contract.js';
import { createFakeCounter } from './support/route-application.js';
import {
  ALLOWED_ORIGIN,
  GATEWAY_ISSUER,
  generateSigningKeys,
  testConfig,
} from './support/test-environment.js';

const IDENTITY_URL = 'http://identity-service.test';
const ORGANIZATION_URL = 'http://organization-service.test';
const BILLING_URL = 'http://billing-service.test';
const PATH = '/v1/billing/subscription';
const CHECKOUT_PATH = '/v1/billing/checkout';
const INVOICES_PATH = '/v1/billing/invoices';
const STRIPE_PATH = '/v1/billing/webhooks/stripe';
const STRIPE_SIGNATURE = 't=1795279200,v1=fixture-signature';
const SESSION = 'billing-session';
const WITHOUT_ORGANIZATION = 'billing-session-without-organization';
const OTHER_ORGANIZATION = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b31';
const subscription = {
  plan: 'free',
  seats: { used: 3, limit: 5 },
  guestCount: 1,
  storage: { attachmentBytesUsed: 120_000_000, limitBytes: 2_000_000_000 },
};

describe('Billing subscription through the public gateway', () => {
  const network = setupServer();
  const credentialCounter = createFakeCounter();
  const webhookAllowance = vi.fn<CountWebhookRequest['execute']>();
  const calls: { service: string; principal: InternalPrincipal }[] = [];
  const webhookCalls: { body: Buffer; signature: string | null; principal: InternalPrincipal }[] =
    [];
  const paymentCalls: {
    service: string;
    principal: InternalPrincipal;
    key: string | null;
    body: unknown;
  }[] = [];
  let app: NestExpressApplication;
  let server: App;
  let organizationAnswer: () => Response | Promise<Response>;
  let billingAnswer: () => Response | Promise<Response>;
  let webhookAnswer: () => Response;

  async function send(session: string | null = SESSION, path = PATH): Promise<request.Response> {
    let call = request(server).get(path);
    if (session !== null) call = call.set('Cookie', `__Host-cw_session=${session}`);
    const response = await call;
    expectPublicResponse('get', PATH, response);
    return response;
  }

  beforeAll(async () => {
    const keys = generateSigningKeys();
    const verifier = async (audience: string, token: string): Promise<InternalPrincipal> => {
      const checker = await InternalTokenVerifier.create({
        audience,
        trustedIssuers: { [GATEWAY_ISSUER]: [keys.publicJwk] },
      });
      return checker.verify(token.replace(/^Bearer /u, ''));
    };
    network.listen({ onUnhandledFrame: 'bypass' });
    network.use(
      http.post(`${IDENTITY_URL}/internal/v1/tokens/introspect`, async ({ request: call }) => {
        const input = (await call.json()) as { readonly token?: string };
        return HttpResponse.json({
          active: true,
          tokenType: 'session',
          sessionId: '019a6a2e-4b1c-7d3e-8f5a-2c9b7e1d4a61',
          userId: CAMILLE.id,
          organizationId: input.token === WITHOUT_ORGANIZATION ? null : ATELIER_NORD_ID,
          role: input.token === WITHOUT_ORGANIZATION ? null : 'owner',
          scopes: ['tasks:read', 'tasks:write'],
          expiresAt: '2026-12-08T13:07:00Z',
        });
      }),
      http.get(`${ORGANIZATION_URL}/internal/v1/organization`, async ({ request: call }) => {
        calls.push({
          service: 'organization',
          principal: await verifier(
            'organization-service',
            call.headers.get('Authorization') ?? '',
          ),
        });
        return organizationAnswer();
      }),
      http.get(`${BILLING_URL}/internal/v1/billing/subscription`, async ({ request: call }) => {
        calls.push({
          service: 'billing',
          principal: await verifier('billing-service', call.headers.get('Authorization') ?? ''),
        });
        return billingAnswer();
      }),
      http.post(`${BILLING_URL}/internal/v1/billing/checkout`, async ({ request: call }) => {
        paymentCalls.push({
          service: 'checkout',
          principal: await verifier('billing-service', call.headers.get('Authorization') ?? ''),
          key: call.headers.get('Idempotency-Key'),
          body: await call.json(),
        });
        return HttpResponse.json(
          { url: 'https://checkout.example.test/session' },
          { headers: { 'Cache-Control': 'private, no-store' } },
        );
      }),
      http.get(`${BILLING_URL}/internal/v1/billing/invoices`, async ({ request: call }) => {
        paymentCalls.push({
          service: 'invoices',
          principal: await verifier('billing-service', call.headers.get('Authorization') ?? ''),
          key: null,
          body: null,
        });
        return HttpResponse.json(
          { items: [], nextCursor: null },
          { headers: { 'Cache-Control': 'private, no-store' } },
        );
      }),
      http.post(`${BILLING_URL}/internal/v1/billing/webhooks/stripe`, async ({ request: call }) => {
        webhookCalls.push({
          body: Buffer.from(await call.arrayBuffer()),
          signature: call.headers.get('Stripe-Signature'),
          principal: await verifier('billing-service', call.headers.get('Authorization') ?? ''),
        });
        return webhookAnswer();
      }),
    );
    const sink = new Writable({
      write(_chunk, _encoding, done): void {
        done();
      },
    });
    app = await createGatewayApplication(
      testConfig(
        {
          IDENTITY_SERVICE_URL: IDENTITY_URL,
          ORGANIZATION_SERVICE_URL: ORGANIZATION_URL,
          BILLING_SERVICE_URL: BILLING_URL,
        },
        keys,
      ),
      sink,
    );
    Object.assign(app.get<symbol, RequestCounter>(REQUEST_COUNTER), credentialCounter);
    Object.assign(app.get(CountWebhookRequest), { execute: webhookAllowance });
    for (const token of [ANONYMOUS_REQUEST_COUNTER, BEARER_FAILURE_COUNTER]) {
      Object.assign(app.get<symbol, RequestCounter>(token), createFakeCounter());
    }
    await app.init();
    server = app.getHttpServer();
  });

  beforeEach(() => {
    calls.length = 0;
    paymentCalls.length = 0;
    webhookCalls.length = 0;
    webhookAllowance.mockReset().mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
    webhookAnswer = () =>
      new HttpResponse(null, {
        status: 204,
        headers: { 'Cache-Control': 'private, no-store' },
      });
    credentialCounter.consume.mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
    organizationAnswer = () => HttpResponse.json(ATELIER_NORD);
    billingAnswer = () =>
      HttpResponse.json(subscription, {
        headers: { 'Cache-Control': 'private, no-store' },
      });
  });

  afterAll(async () => {
    await app.close();
    network.close();
  });

  it('relays the exact Stripe JSON bytes and signature without a browser session', async () => {
    const body = '{\n  "provider-fixture": "événement"\n}\n';
    const response = await request(server)
      .post(STRIPE_PATH)
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', STRIPE_SIGNATURE)
      .send(body);
    expectPublicResponse('post', STRIPE_PATH, response);
    expect(response.status).toBe(204);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(webhookCalls).toHaveLength(1);
    expect(webhookCalls[0]).toMatchObject({
      body: Buffer.from(body),
      signature: STRIPE_SIGNATURE,
      principal: { actor: { type: 'system', id: GATEWAY_ISSUER }, organizationId: null },
    });
    expect(calls).toHaveLength(0);
  });

  it('returns the public Stripe quota error before forwarding', async () => {
    webhookAllowance.mockResolvedValue({ allowed: false, retryAfterSeconds: 9 });
    const response = await request(server)
      .post(STRIPE_PATH)
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', STRIPE_SIGNATURE)
      .send('{}');
    expectPublicResponse('post', STRIPE_PATH, response);
    expect(response.status).toBe(429);
    expect(response.headers['retry-after']).toBe('9');
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(webhookAllowance).toHaveBeenCalledWith(expect.any(String), 'stripe');
    expect(webhookCalls).toHaveLength(0);
  });

  it('discards the upstream details of an invalid Stripe signature', async () => {
    webhookAnswer = () =>
      HttpResponse.json(
        {
          type: 'about:blank',
          title: 'Untrusted upstream title',
          status: 400,
          code: 'billing.invalid-webhook-signature',
          details: { providerId: 'fixture-provider-id' },
        },
        { status: 400, headers: { 'Content-Type': 'application/problem+json' } },
      );
    const response = await request(server)
      .post(STRIPE_PATH)
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', STRIPE_SIGNATURE)
      .send('{}');
    expectPublicResponse('post', STRIPE_PATH, response);
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ code: 'billing.invalid-webhook-signature' });
    expect(response.body).not.toHaveProperty('details');
    expect(response.text).not.toContain('fixture-provider-id');
    expect(webhookCalls).toHaveLength(1);
  });

  it.each([
    ['gzip', '{}', 'billing.invalid-webhook'],
    ['identity', 'x'.repeat(1_048_577), 'request.body-too-large'],
  ])('rejects %s Stripe parser errors before forwarding', async (encoding, body, code) => {
    const response = await request(server)
      .post(STRIPE_PATH)
      .set('Content-Type', 'application/json')
      .set('Content-Encoding', encoding)
      .set('Stripe-Signature', STRIPE_SIGNATURE)
      .send(body);
    expectPublicResponse('post', STRIPE_PATH, response);
    expect(response.status).toBe(400);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(response.body).toMatchObject({ code });
    expect(webhookCalls).toHaveLength(0);
  });

  it('checks the current owner and signs both service calls with the selected tenant', async () => {
    const response = await request(server)
      .get(PATH)
      .set('Cookie', `__Host-cw_session=${SESSION}`)
      .set('If-None-Match', '*');
    expectPublicResponse('get', PATH, response);
    expect(response.status).toBe(200);
    expect(response.body).toEqual(subscription);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(calls.map(({ service }) => service)).toEqual(['organization', 'billing']);
    for (const { principal } of calls) {
      expect(principal).toMatchObject({
        actor: { type: 'user', id: CAMILLE.id },
        organizationId: ATELIER_NORD_ID,
      });
    }
  });

  it('refuses a former owner before calling Billing', async () => {
    organizationAnswer = () => HttpResponse.json({ ...ATELIER_NORD, role: 'member' });
    const response = await send();
    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: 'organization.role-forbidden' });
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(calls.map(({ service }) => service)).toEqual(['organization']);
  });

  it('rejects a wrong-organization authority response without calling Billing', async () => {
    organizationAnswer = () => HttpResponse.json({ ...ATELIER_NORD, id: OTHER_ORGANIZATION });
    const response = await send();
    expect(response.status).toBe(503);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(calls.map(({ service }) => service)).toEqual(['organization']);
  });

  it('keeps missing session, unselected tenant and invalid input private', async () => {
    const missing = await send(null);
    const noOrganization = await send(WITHOUT_ORGANIZATION);
    const invalid = await send(SESSION, `${PATH}?tenant=untrusted`);
    const malformed = await request(server)
      .get(PATH)
      .set('Cookie', `__Host-cw_session=${SESSION}`)
      .set('Content-Type', 'application/json')
      .send('{"broken":');
    expectPublicResponse('get', PATH, malformed);
    expect([missing.status, noOrganization.status, invalid.status, malformed.status]).toEqual([
      401, 403, 400, 400,
    ]);
    for (const response of [missing, noOrganization, invalid, malformed]) {
      expect(response.headers['cache-control']).toBe('private, no-store');
    }
    expect(calls).toHaveLength(0);
  });

  it('returns a private 503 for an unavailable Billing source', async () => {
    billingAnswer = () =>
      HttpResponse.json(
        { type: 'about:blank', title: 'Unavailable', status: 503, code: 'billing.unavailable' },
        { status: 503, headers: { 'Content-Type': 'application/problem+json' } },
      );
    const response = await send();
    expect(response.status).toBe(503);
    expect(response.headers['cache-control']).toBe('private, no-store');
  });

  it('rejects an exhausted session rate limit before either service is called', async () => {
    credentialCounter.consume.mockResolvedValue({ allowed: false, retryAfterSeconds: 12 });
    const response = await send();
    expect(response.status).toBe(429);
    expect(response.headers['retry-after']).toBe('12');
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(calls).toHaveLength(0);
  });

  it('returns a bounded private failure for a slow Organization authority', async () => {
    organizationAnswer = async () => {
      await delay(2_500);
      return HttpResponse.json(ATELIER_NORD);
    };
    const response = await send();
    expect(response.status).toBe(503);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(calls.map(({ service }) => service)).toEqual(['organization']);
  });
  it('checks ownership for each checkout replay and invoice request and forwards the signed tenant', async () => {
    const checkout = async () =>
      request(server)
        .post(CHECKOUT_PATH)
        .set('Cookie', `__Host-cw_session=${SESSION}`)
        .set('Origin', ALLOWED_ORIGIN)
        .set('Idempotency-Key', 'checkout-fixture-123')
        .send({ plan: 'team' });
    const first = await checkout();
    const replay = await checkout();
    const invoices = await request(server)
      .get(INVOICES_PATH)
      .set('Cookie', `__Host-cw_session=${SESSION}`);
    expectPublicResponse('post', CHECKOUT_PATH, first);
    expectPublicResponse('post', CHECKOUT_PATH, replay);
    expectPublicResponse('get', INVOICES_PATH, invoices);
    for (const response of [first, replay, invoices]) {
      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toBe('private, no-store');
    }
    expect(first.body).toEqual({ url: 'https://checkout.example.test/session' });
    expect(invoices.body).toEqual({ items: [], nextCursor: null });
    expect(calls.map(({ service }) => service)).toEqual([
      'organization',
      'organization',
      'organization',
    ]);
    expect(paymentCalls.map(({ service }) => service)).toEqual([
      'checkout',
      'checkout',
      'invoices',
    ]);
    expect(paymentCalls.slice(0, 2)).toMatchObject([
      { key: 'checkout-fixture-123', body: { plan: 'team' } },
      { key: 'checkout-fixture-123', body: { plan: 'team' } },
    ]);
    for (const { principal } of [...calls, ...paymentCalls]) {
      expect(principal).toMatchObject({
        actor: { type: 'user', id: CAMILLE.id },
        organizationId: ATELIER_NORD_ID,
      });
    }
  });

  it('rejects revoked owners and malformed checkout without reaching Billing and keeps errors private', async () => {
    organizationAnswer = () => HttpResponse.json({ ...ATELIER_NORD, role: 'member' });
    const checkout = await request(server)
      .post(CHECKOUT_PATH)
      .set('Cookie', `__Host-cw_session=${SESSION}`)
      .set('Origin', ALLOWED_ORIGIN)
      .set('Idempotency-Key', 'checkout-fixture-123')
      .send({ plan: 'team' });
    const invoices = await request(server)
      .get(INVOICES_PATH)
      .set('Cookie', `__Host-cw_session=${SESSION}`);
    const malformed = await request(server)
      .post(CHECKOUT_PATH)
      .set('Cookie', `__Host-cw_session=${SESSION}`)
      .set('Origin', ALLOWED_ORIGIN)
      .send({ plan: 'team' });
    expectPublicResponse('post', CHECKOUT_PATH, checkout);
    expectPublicResponse('get', INVOICES_PATH, invoices);
    expectPublicResponse('post', CHECKOUT_PATH, malformed);
    expect([checkout.status, invoices.status, malformed.status]).toEqual([403, 403, 400]);
    for (const response of [checkout, invoices, malformed])
      expect(response.headers['cache-control']).toBe('private, no-store');
    expect(paymentCalls).toHaveLength(0);
  });

  it('forwards the Checkout interval the owner picks and relays an unavailable price', async () => {
    const first = await request(server)
      .post(CHECKOUT_PATH)
      .set('Cookie', `__Host-cw_session=${SESSION}`)
      .set('Origin', ALLOWED_ORIGIN)
      .set('Idempotency-Key', 'checkout-interval-1')
      .send({ plan: 'team', interval: 'month' });
    expectPublicResponse('post', CHECKOUT_PATH, first);
    expect(first.status).toBe(200);
    expect(paymentCalls[0]).toMatchObject({ body: { plan: 'team', interval: 'month' } });
  });
});

/** The routes `@cadenway/contracts` 0.52 adds to `openapi/public/billing.yaml`. */
describe('Billing plans, seats, plan changes, portal and sales requests through the gateway', () => {
  const network = setupServer();
  const credentialCounter = createFakeCounter();
  const calls: {
    service: 'organization' | 'billing';
    method: string;
    path: string;
    headers: Headers;
    body: unknown;
    principal: InternalPrincipal;
  }[] = [];
  let app: NestExpressApplication;
  let server: App;
  let organizationAnswer: () => Response;
  let billingAnswer: (method: string, path: string) => Response;

  const PRIVATE = { 'Cache-Control': 'private, no-store' };
  const CATALOG = {
    plans: [
      {
        plan: 'free',
        availability: 'included',
        limits: {
          seatLimit: 10,
          storageByteLimit: 5_000_000_000,
          apiCallsPerMonth: 10_000,
          automationRunsPerMonth: 1_000,
          auditLogRetentionDays: 30,
        },
        features: ['social-sign-in', 'all-views-and-documents'],
        prices: [],
        defaultCheckoutInterval: null,
      },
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
        features: ['on-demand-seats', 'unlimited-members'],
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
  const DETAILS = {
    plan: 'team',
    status: 'active',
    version: 7,
    seats: { used: 18, limit: 25, quantity: 25 },
    price: {
      interval: 'year',
      unitAmountMinorUnits: 6000,
      monthlyUnitAmountMinorUnits: 500,
      currency: 'EUR',
      taxBehavior: 'exclusive',
    },
    billingPeriod: { start: '2026-03-01T00:00:00Z', end: '2027-03-01T00:00:00Z' },
    scheduledSeatChange: null,
    scheduledPlanChange: null,
    upcomingInvoice: null,
    paymentMethod: null,
    billingContact: null,
    partial: ['upcomingInvoice', 'paymentMethod', 'billingContact'],
  };
  const SEAT_CHANGE = {
    version: 8,
    seats: { used: 18, limit: 27, quantity: 27 },
    scheduledSeatChange: null,
  };
  const USAGE = {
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
  const RECEIPT = {
    id: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d60',
    submittedAt: '2026-11-24T10:15:00Z',
  };

  function billingProblem(status: number, code: string, details?: object): Response {
    return HttpResponse.json(
      { type: 'about:blank', title: 'x', status, code, ...(details ? { details } : {}) },
      { status, headers: { ...PRIVATE, 'Content-Type': 'application/problem+json' } },
    );
  }

  /** Billing's success answer for each new internal operation. */
  function billingSuccess(method: string, path: string): Response {
    switch (`${method} ${path}`) {
      case 'GET /internal/v1/billing/plans':
        return HttpResponse.json(CATALOG, { headers: { 'Cache-Control': 'private, max-age=300' } });
      case 'GET /internal/v1/billing/subscription/details':
        return HttpResponse.json(DETAILS, { headers: { ...PRIVATE, ETag: '"7"' } });
      case 'GET /internal/v1/billing/usage':
        return HttpResponse.json(USAGE, { headers: PRIVATE });
      case 'PUT /internal/v1/billing/subscription/seats':
        return HttpResponse.json(SEAT_CHANGE, { headers: { ...PRIVATE, ETag: '"8"' } });
      case 'PUT /internal/v1/billing/subscription/scheduled-plan-change':
        return HttpResponse.json(
          {
            version: 9,
            scheduledPlanChange: { plan: 'free', effectiveAt: '2027-03-01T00:00:00Z' },
          },
          { headers: { ...PRIVATE, ETag: '"9"' } },
        );
      case 'POST /internal/v1/billing/portal':
        return HttpResponse.json(
          { url: 'https://billing.stripe.com/p/session/test_YWNjdF8xTm9yZA' },
          { headers: PRIVATE },
        );
      case 'POST /internal/v1/billing/sales-requests':
        return HttpResponse.json(RECEIPT, { status: 202, headers: PRIVATE });
      default:
        return new HttpResponse(null, { status: 204, headers: { ...PRIVATE, ETag: '"10"' } });
    }
  }

  async function send(
    method: 'get' | 'put' | 'post' | 'delete',
    path: string,
    options: {
      readonly session?: string;
      readonly body?: object;
      readonly headers?: Readonly<Record<string, string>>;
      readonly origin?: string | null;
    } = {},
  ): Promise<request.Response> {
    let pending = request(server)
      [method](path)
      .set('Cookie', `__Host-cw_session=${options.session ?? SESSION}`);
    const origin =
      options.origin === undefined && method !== 'get' ? ALLOWED_ORIGIN : options.origin;
    if (typeof origin === 'string') pending = pending.set('Origin', origin);
    for (const [name, value] of Object.entries(options.headers ?? {})) {
      pending = pending.set(name, value);
    }
    const response = options.body === undefined ? await pending : await pending.send(options.body);
    expectPublicResponse(method, path, response);
    return response;
  }

  const billingCalls = (): typeof calls => calls.filter((call) => call.service === 'billing');
  const WRITE = { 'If-Match': '"7"', 'Idempotency-Key': 'seats-key-1' };

  beforeAll(async () => {
    const keys = generateSigningKeys();
    const verify = async (audience: string, call: Request): Promise<InternalPrincipal> => {
      const checker = await InternalTokenVerifier.create({
        audience,
        trustedIssuers: { [GATEWAY_ISSUER]: [keys.publicJwk] },
      });
      return checker.verify((call.headers.get('Authorization') ?? '').replace(/^Bearer /u, ''));
    };
    async function record(service: 'organization' | 'billing', call: Request): Promise<void> {
      const text = await call.clone().text();
      calls.push({
        service,
        method: call.method,
        path: new URL(call.url).pathname,
        headers: call.headers,
        body: text === '' ? undefined : (JSON.parse(text) as unknown),
        principal: await verify(`${service}-service`, call),
      });
    }
    network.listen({ onUnhandledFrame: 'bypass' });
    network.use(
      http.post(`${IDENTITY_URL}/internal/v1/tokens/introspect`, async ({ request: call }) => {
        const input = (await call.json()) as { readonly token?: string };
        const selected = input.token !== WITHOUT_ORGANIZATION;
        return HttpResponse.json({
          active: true,
          tokenType: 'session',
          sessionId: '019a6a2e-4b1c-7d3e-8f5a-2c9b7e1d4a61',
          userId: CAMILLE.id,
          organizationId: selected ? ATELIER_NORD_ID : null,
          role: selected ? 'owner' : null,
          scopes: ['tasks:read', 'tasks:write'],
          expiresAt: '2026-12-08T13:07:00Z',
        });
      }),
      http.get(`${ORGANIZATION_URL}/internal/v1/organization`, async ({ request: call }) => {
        await record('organization', call);
        return organizationAnswer();
      }),
      http.all(`${BILLING_URL}/internal/v1/billing/*`, async ({ request: call }) => {
        await record('billing', call);
        return billingAnswer(call.method, new URL(call.url).pathname);
      }),
    );
    const sink = new Writable({
      write(_chunk, _encoding, done): void {
        done();
      },
    });
    app = await createGatewayApplication(
      testConfig(
        {
          IDENTITY_SERVICE_URL: IDENTITY_URL,
          ORGANIZATION_SERVICE_URL: ORGANIZATION_URL,
          BILLING_SERVICE_URL: BILLING_URL,
        },
        keys,
      ),
      sink,
    );
    Object.assign(app.get<symbol, RequestCounter>(REQUEST_COUNTER), credentialCounter);
    for (const token of [ANONYMOUS_REQUEST_COUNTER, BEARER_FAILURE_COUNTER]) {
      Object.assign(app.get<symbol, RequestCounter>(token), createFakeCounter());
    }
    await app.init();
    server = app.getHttpServer();
  });

  beforeEach(() => {
    calls.length = 0;
    credentialCounter.consume.mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
    organizationAnswer = () => HttpResponse.json(ATELIER_NORD);
    billingAnswer = billingSuccess;
  });

  afterAll(async () => {
    await app.close();
    network.close();
  });

  describe('plan catalog', () => {
    it('serves any session, without a selected organization or a membership check', async () => {
      const response = await send('get', '/v1/billing/plans', { session: WITHOUT_ORGANIZATION });
      expect(response.status).toBe(200);
      expect(response.body).toEqual(CATALOG);
      expect(response.headers['cache-control']).toBe('private, max-age=300');
      expect(calls.map(({ service }) => service)).toEqual(['billing']);
      expect(calls[0]?.principal).toMatchObject({
        actor: { type: 'user', id: CAMILLE.id },
        organizationId: null,
      });
    });

    it('keeps an unavailable catalog out of every cache', async () => {
      billingAnswer = () => billingProblem(503, 'billing.unavailable');
      const response = await send('get', '/v1/billing/plans');
      expect(response.status).toBe(503);
      expect(response.body).toMatchObject({ code: 'billing.unavailable' });
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(billingCalls()).toHaveLength(2);
    });

    it('rejects an exhausted session rate limit before calling Billing', async () => {
      credentialCounter.consume.mockResolvedValue({ allowed: false, retryAfterSeconds: 7 });
      const response = await send('get', '/v1/billing/plans');
      expect(response.status).toBe(429);
      expect(response.headers['retry-after']).toBe('7');
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(calls).toHaveLength(0);
    });
  });

  describe('subscription details and seats', () => {
    it('checks the owner, then answers the details with the record ETag', async () => {
      const response = await send('get', '/v1/billing/subscription/details', {
        headers: { 'If-Organization-Match': ATELIER_NORD_ID },
      });
      expect(response.status).toBe(200);
      expect(response.body).toEqual(DETAILS);
      expect(response.headers.etag).toBe('"7"');
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(calls.map(({ service }) => service)).toEqual(['organization', 'billing']);
    });

    it('rechecks the owner on a replayed seat change and forwards If-Match and the key once each', async () => {
      const first = await send('put', '/v1/billing/subscription/seats', {
        body: { quantity: 27 },
        headers: WRITE,
      });
      const replay = await send('put', '/v1/billing/subscription/seats', {
        body: { quantity: 27 },
        headers: WRITE,
      });
      for (const response of [first, replay]) {
        expect(response.status).toBe(200);
        expect(response.body).toEqual(SEAT_CHANGE);
        expect(response.headers.etag).toBe('"8"');
        expect(response.headers['cache-control']).toBe('private, no-store');
      }
      expect(calls.map(({ service }) => service)).toEqual([
        'organization',
        'billing',
        'organization',
        'billing',
      ]);
      for (const call of billingCalls()) {
        expect(call).toMatchObject({
          method: 'PUT',
          path: '/internal/v1/billing/subscription/seats',
          body: { quantity: 27 },
          principal: { actor: { type: 'user', id: CAMILLE.id }, organizationId: ATELIER_NORD_ID },
        });
        expect(call.headers.get('If-Match')).toBe('"7"');
        expect(call.headers.get('Idempotency-Key')).toBe('seats-key-1');
      }
    });

    it('relays a version mismatch and a quantity below usage with their details', async () => {
      billingAnswer = () => billingProblem(412, 'request.version-mismatch', { version: 9 });
      const mismatch = await send('put', '/v1/billing/subscription/seats', {
        body: { quantity: 27 },
        headers: WRITE,
      });
      billingAnswer = () => billingProblem(409, 'billing.seats-below-usage', { seatsInUse: 18 });
      const belowUsage = await send('put', '/v1/billing/subscription/seats', {
        body: { quantity: 16 },
        headers: WRITE,
      });
      expect(mismatch.status).toBe(412);
      expect(mismatch.body).toMatchObject({
        code: 'request.version-mismatch',
        title: 'The subscription changed in the meantime.',
        details: { version: 9 },
      });
      expect(belowUsage.status).toBe(409);
      expect(belowUsage.body).toMatchObject({
        code: 'billing.seats-below-usage',
        title: 'There are more members than requested seats.',
        details: { seatsInUse: 18 },
      });
      for (const response of [mismatch, belowUsage]) {
        expect(response.headers['cache-control']).toBe('private, no-store');
      }
    });

    it('never retries a seat change Billing could not complete', async () => {
      billingAnswer = () => billingProblem(503, 'billing.unavailable');
      const response = await send('put', '/v1/billing/subscription/seats', {
        body: { quantity: 27 },
        headers: WRITE,
      });
      expect(response.status).toBe(503);
      expect(response.body).toMatchObject({ code: 'billing.unavailable' });
      expect(billingCalls()).toHaveLength(1);
    });

    it.each([
      ['without If-Match', { 'Idempotency-Key': 'k' }, ALLOWED_ORIGIN, 400],
      ['without Idempotency-Key', { 'If-Match': '"7"' }, ALLOWED_ORIGIN, 400],
      ['with a malformed If-Match', { ...WRITE, 'If-Match': '7' }, ALLOWED_ORIGIN, 400],
      ['from another site', WRITE, 'https://elsewhere.example', 403],
    ])('refuses a seat change %s before any call', async (_case, headers, origin, status) => {
      const response = await send('put', '/v1/billing/subscription/seats', {
        body: { quantity: 27 },
        headers,
        origin,
      });
      expect(response.status).toBe(status);
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(calls).toHaveLength(0);
    });

    it('refuses a former owner before calling Billing', async () => {
      organizationAnswer = () => HttpResponse.json({ ...ATELIER_NORD, role: 'admin' });
      const response = await send('delete', '/v1/billing/subscription/scheduled-seat-change', {
        headers: WRITE,
      });
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: 'organization.role-forbidden' });
      expect(billingCalls()).toHaveLength(0);
    });

    it('refuses another organization than the one the client expects', async () => {
      const response = await send('put', '/v1/billing/subscription/seats', {
        body: { quantity: 27 },
        headers: { ...WRITE, 'If-Organization-Match': '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b31' },
      });
      expect(response.status).toBe(412);
      expect(response.body).toMatchObject({ code: 'organization.context-changed' });
      expect(calls).toHaveLength(0);
    });
  });

  describe('monthly usage', () => {
    it('checks the owner, then answers the counters of the selected organization', async () => {
      const response = await send('get', '/v1/billing/usage', {
        headers: { 'If-Organization-Match': ATELIER_NORD_ID },
      });
      expect(response.status).toBe(200);
      expect(response.body).toEqual(USAGE);
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(calls.map(({ service }) => service)).toEqual(['organization', 'billing']);
      expect(billingCalls()[0]).toMatchObject({
        method: 'GET',
        path: '/internal/v1/billing/usage',
        principal: { actor: { type: 'user', id: CAMILLE.id }, organizationId: ATELIER_NORD_ID },
      });
    });

    it('refuses a former owner before calling Billing', async () => {
      organizationAnswer = () => HttpResponse.json({ ...ATELIER_NORD, role: 'member' });
      const response = await send('get', '/v1/billing/usage');
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: 'organization.role-forbidden' });
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(billingCalls()).toHaveLength(0);
    });

    it('refuses another organization than the one the client expects', async () => {
      const response = await send('get', '/v1/billing/usage', {
        headers: { 'If-Organization-Match': '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b31' },
      });
      expect(response.status).toBe(412);
      expect(response.body).toMatchObject({ code: 'organization.context-changed' });
      expect(calls).toHaveLength(0);
    });

    it('retries an unavailable Billing read once and answers a private 503 without details', async () => {
      billingAnswer = () =>
        billingProblem(503, 'billing.unavailable', { service: 'billing-service', reason: 'x' });
      const response = await send('get', '/v1/billing/usage');
      expect(response.status).toBe(503);
      expect(response.body).toMatchObject({ code: 'billing.unavailable' });
      expect(response.body).not.toHaveProperty('details');
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(billingCalls()).toHaveLength(2);
    });

    it('rejects a session without a selected organization and an unknown query key', async () => {
      const unselected = await send('get', '/v1/billing/usage', { session: WITHOUT_ORGANIZATION });
      const invalid = await request(server)
        .get('/v1/billing/usage?month=2026-12')
        .set('Cookie', `__Host-cw_session=${SESSION}`);
      expectPublicResponse('get', '/v1/billing/usage', invalid);
      expect(unselected.status).toBe(403);
      expect(invalid.status).toBe(400);
      for (const response of [unselected, invalid]) {
        expect(response.headers['cache-control']).toBe('private, no-store');
      }
      expect(calls).toHaveLength(0);
    });

    it('rejects an exhausted session rate limit before either service is called', async () => {
      credentialCounter.consume.mockResolvedValue({ allowed: false, retryAfterSeconds: 4 });
      const response = await send('get', '/v1/billing/usage');
      expect(response.status).toBe(429);
      expect(response.headers['retry-after']).toBe('4');
      expect(calls).toHaveLength(0);
    });
  });

  describe('scheduled changes', () => {
    it('cancels the seat decrease and the plan change with 204 and the record ETag', async () => {
      const seats = await send('delete', '/v1/billing/subscription/scheduled-seat-change', {
        headers: WRITE,
      });
      const plan = await send('delete', '/v1/billing/subscription/scheduled-plan-change', {
        headers: { ...WRITE, 'Idempotency-Key': 'keep-team' },
      });
      for (const response of [seats, plan]) {
        expect(response.status).toBe(204);
        expect(response.headers.etag).toBe('"10"');
        expect(response.headers['cache-control']).toBe('private, no-store');
      }
      expect(billingCalls().map(({ method, path }) => `${method} ${path}`)).toEqual([
        'DELETE /internal/v1/billing/subscription/scheduled-seat-change',
        'DELETE /internal/v1/billing/subscription/scheduled-plan-change',
      ]);
      expect(billingCalls()[1]?.headers.get('Idempotency-Key')).toBe('keep-team');
    });

    it('schedules the return to Free, or relays usage above the Free plan', async () => {
      const scheduled = await send('put', '/v1/billing/subscription/scheduled-plan-change', {
        body: { plan: 'free' },
        headers: WRITE,
      });
      expect(scheduled.status).toBe(200);
      expect(scheduled.headers.etag).toBe('"9"');
      expect(scheduled.body).toMatchObject({ scheduledPlanChange: { plan: 'free' } });
      const usage = {
        seatsInUse: 18,
        seatLimit: 10,
        storageBytesUsed: 10_400_000_000,
        storageByteLimit: 5_000_000_000,
      };
      billingAnswer = () => billingProblem(409, 'billing.usage-exceeds-plan', usage);
      const refused = await send('put', '/v1/billing/subscription/scheduled-plan-change', {
        body: { plan: 'free' },
        headers: WRITE,
      });
      expect(refused.status).toBe(409);
      expect(refused.body).toMatchObject({ code: 'billing.usage-exceeds-plan', details: usage });
    });

    it('relays a change still being applied', async () => {
      billingAnswer = () => billingProblem(409, 'billing.subscription-change-in-progress');
      const response = await send('delete', '/v1/billing/subscription/scheduled-plan-change', {
        headers: WRITE,
      });
      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ code: 'billing.subscription-change-in-progress' });
    });
  });

  describe('portal and sales requests', () => {
    it('opens a portal session for the owner, once per call', async () => {
      const response = await send('post', '/v1/billing/portal', {
        body: { flow: 'payment-method-update', returnPath: '/fr/organization/billing' },
      });
      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        url: 'https://billing.stripe.com/p/session/test_YWNjdF8xTm9yZA',
      });
      expect(billingCalls()[0]?.body).toEqual({
        flow: 'payment-method-update',
        returnPath: '/fr/organization/billing',
      });
    });

    it('relays a missing Stripe customer', async () => {
      billingAnswer = () => billingProblem(409, 'billing.customer-missing');
      const response = await send('post', '/v1/billing/portal', { body: {} });
      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ code: 'billing.customer-missing' });
      expect(billingCalls()).toHaveLength(1);
    });

    it('records a one-click sales request with its key and answers 202', async () => {
      const response = await send('post', '/v1/billing/sales-requests', {
        body: {},
        headers: { 'Idempotency-Key': 'sales-key-1' },
      });
      expect(response.status).toBe(202);
      expect(response.body).toEqual(RECEIPT);
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(billingCalls()[0]?.headers.get('Idempotency-Key')).toBe('sales-key-1');
      expect(billingCalls()[0]?.body).toEqual({ plan: 'enterprise' });
    });

    it('refuses a sales request without a key before any call', async () => {
      const response = await send('post', '/v1/billing/sales-requests', { body: {} });
      expect(response.status).toBe(400);
      expect(calls).toHaveLength(0);
    });
  });

  it.each([
    ['get', '/v1/billing/subscription/details', undefined, undefined],
    ['get', '/v1/billing/usage', undefined, undefined],
    ['put', '/v1/billing/subscription/seats', { quantity: 27 }, WRITE],
    ['post', '/v1/billing/portal', {}, undefined],
    ['get', '/v1/billing/plans', undefined, undefined],
  ] as const)(
    'answers %s %s with 503 and Retry-After while Billing does not serve it',
    async (method, path, body, headers) => {
      billingAnswer = () => billingProblem(404, 'http.not-found');
      const response = await send(method, path, {
        ...(body === undefined ? {} : { body }),
        ...(headers === undefined ? {} : { headers }),
      });
      expect(response.status).toBe(503);
      expect(response.body).toMatchObject({
        code: 'upstream.unavailable',
        details: { service: 'billing-service' },
      });
      expect(response.headers['retry-after']).toBe('10');
      expect(response.headers['cache-control']).toBe('private, no-store');
    },
  );
});
