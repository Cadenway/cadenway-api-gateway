import { Writable } from 'node:stream';

import { InternalTokenVerifier, type InternalPrincipal } from '@cadenway/nest-common';
import type { OutgoingEvent, PublishedEvent } from '@cadenway/nest-messaging';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { delay, http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';

import { IdentityServiceClient } from '../src/clients/identity-service.client.js';
import { OrganizationServiceClient } from '../src/clients/organization-service.client.js';
import { createGatewayApplication } from '../src/gateway-application.js';
import { API_USAGE_EVENT_PUBLISHER } from '../src/modules/api-usage/composition/tokens/api-usage/api-usage-event-publisher.token.js';
import type { RequestCounter } from '../src/modules/rate-limit/application/ports/outbound/counters/requests/request-counter.port.js';
import { MeterApiCall } from '../src/modules/rate-limit/application/use-cases/commands/requests/meter-api-call/meter-api-call.use-case.js';
import { ANONYMOUS_REQUEST_COUNTER } from '../src/modules/rate-limit/composition/tokens/addresses/anonymous-request-counter.token.js';
import { BEARER_FAILURE_COUNTER } from '../src/modules/rate-limit/composition/tokens/addresses/bearer-failure-counter.token.js';
import { REQUEST_COUNTER } from '../src/modules/rate-limit/composition/tokens/requests/request-counter.token.js';
import {
  ATELIER_NORD_ID,
  CAMILLE_ORGANIZATION_TOKEN,
  createFakeIdentity,
  MEMBERS_API_TOKEN,
  MEMBERS_TOKEN,
} from './support/fake-identity.js';
import { CAMILLE_MEMBER, createFakeOrganization } from './support/fake-organization.js';
import { expectPublicResponse } from './support/public-contract.js';
import { createFakeCounter } from './support/route-application.js';
import { generateSigningKeys, GATEWAY_ISSUER, testConfig } from './support/test-environment.js';

const BILLING_URL = 'http://billing-service.test';
/** A NATS address nothing listens on; the publisher is stubbed before it would connect. */
const UNREACHABLE_NATS = 'nats://127.0.0.1:1';
const QUOTA_STATUS_URL = `${BILLING_URL}/internal/v1/billing/quota-status`;

/** The first instant of the current UTC month and of the next one, as Billing reports them. */
function currentPeriod(): { readonly start: string; readonly end: string } {
  const now = new Date();
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  return {
    start: new Date(start).toISOString().replace('.000Z', 'Z'),
    end: new Date(end).toISOString().replace('.000Z', 'Z'),
  };
}

/** A `200` of `getBillingQuotaStatusInternal` for the current month. */
function quotaStatus(exceeded: boolean): Response {
  const period = currentPeriod();
  const retryAfterSeconds = Math.max(1, Math.ceil((Date.parse(period.end) - Date.now()) / 1000));
  return HttpResponse.json(
    {
      period,
      apiCalls: exceeded ? { exceeded, retryAfterSeconds } : { exceeded },
      automationRuns: { exceeded: false },
    },
    { headers: { 'Cache-Control': 'private, max-age=60' } },
  );
}

describe('Monthly API call allowance of personal API tokens', () => {
  const network = setupServer();
  const keys = generateSigningKeys();
  const quotaReads: InternalPrincipal[] = [];
  let billingAnswer: () => Response | Promise<Response>;
  let app: NestExpressApplication | undefined;

  /** Starts a gateway with fresh quota statuses and fake identity and organization services. */
  async function gateway(
    enforced: boolean,
  ): Promise<{ server: App; meter: MockInstance<MeterApiCall['execute']> }> {
    const sink = new Writable({
      write(_chunk, _encoding, done): void {
        done();
      },
    });
    // Enforcement requires metering, which is on with a broker stub that acknowledges: the
    // integration setup has no NATS.
    app = await createGatewayApplication(
      testConfig(
        {
          BILLING_SERVICE_URL: BILLING_URL,
          API_CALLS_QUOTA_ENFORCED: String(enforced),
          API_USAGE_METERING_ENABLED: 'true',
          NATS_URL: UNREACHABLE_NATS,
        },
        keys,
      ),
      sink,
    );
    const events: object = app.get(API_USAGE_EVENT_PUBLISHER);
    Object.assign(events, {
      publishEnvelope: (event: OutgoingEvent): Promise<PublishedEvent> =>
        Promise.resolve({
          id: event.payload.id,
          stream: event.stream,
          streamSequence: 1,
          duplicate: false,
        }),
      start: (): void => undefined,
      stop: (): Promise<void> => Promise.resolve(),
    });
    Object.defineProperty(events, 'connected', { value: true });
    for (const token of [REQUEST_COUNTER, ANONYMOUS_REQUEST_COUNTER, BEARER_FAILURE_COUNTER]) {
      Object.assign(app.get<symbol, RequestCounter>(token), createFakeCounter());
    }
    const identity = createFakeIdentity();
    identity.lookupStatusMessages.mockResolvedValue([]);
    const organization = createFakeOrganization();
    organization.listMembers.mockResolvedValue({
      items: [CAMILLE_MEMBER],
      nextCursor: null,
      total: 1,
      counts: { owner: 1, admin: 0, member: 0, guest: 0 },
    });
    Object.assign(app.get(IdentityServiceClient), identity);
    Object.assign(app.get(OrganizationServiceClient), organization);
    const meter = vi.spyOn(app.get(MeterApiCall), 'execute');
    await app.init();
    return { server: app.getHttpServer(), meter };
  }

  /** Lists the members with a bearer token or a session cookie. */
  async function listMembers(
    server: App,
    credential: { readonly bearer?: string; readonly cookie?: string },
  ): Promise<request.Response> {
    let pending = request(server).get('/v1/members');
    if (credential.bearer !== undefined) pending = pending.set('Authorization', credential.bearer);
    if (credential.cookie !== undefined) pending = pending.set('Cookie', credential.cookie);
    const response = await pending;
    expectPublicResponse('get', '/v1/members', response);
    return response;
  }

  beforeAll(async () => {
    const verifier = await InternalTokenVerifier.create({
      audience: 'billing-service',
      trustedIssuers: { [GATEWAY_ISSUER]: [keys.publicJwk] },
    });
    network.listen({ onUnhandledFrame: 'bypass' });
    network.use(
      http.get(QUOTA_STATUS_URL, async ({ request: call }) => {
        quotaReads.push(
          await verifier.verify((call.headers.get('Authorization') ?? '').replace(/^Bearer /u, '')),
        );
        return billingAnswer();
      }),
    );
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    quotaReads.length = 0;
    vi.restoreAllMocks();
  });

  afterAll(() => {
    network.close();
  });

  it('refuses a token over the allowance with 429 and Retry-After until the next UTC month, unmetered', async () => {
    billingAnswer = () => quotaStatus(true);
    const { server, meter } = await gateway(true);

    const before = Math.ceil((Date.parse(currentPeriod().end) - Date.now()) / 1000);
    const first = await listMembers(server, { bearer: `Bearer ${MEMBERS_TOKEN}` });
    const second = await listMembers(server, { bearer: `Bearer ${MEMBERS_TOKEN}` });

    for (const response of [first, second]) {
      expect(response.status).toBe(429);
      expect(response.headers['content-type']).toMatch(/^application\/problem\+json/u);
      expect(response.body).toMatchObject({
        type: 'about:blank',
        title: 'Too Many Requests',
        status: 429,
        code: 'quota.api-calls-exceeded',
        detail: 'The organization has used its monthly API call allowance.',
      });
      const retryAfter = Number(response.headers['retry-after']);
      expect(Number.isInteger(retryAfter)).toBe(true);
      expect(retryAfter).toBeGreaterThanOrEqual(1);
      expect(retryAfter).toBeLessThanOrEqual(before);
      expect(retryAfter).toBeGreaterThanOrEqual(before - 5);
    }
    expect(meter).not.toHaveBeenCalled();
    // One Billing read for both requests, as the gateway itself, for the organization of the token.
    expect(quotaReads).toHaveLength(1);
    expect(quotaReads[0]).toMatchObject({
      issuer: GATEWAY_ISSUER,
      actor: { type: 'system', id: 'api-gateway' },
      organizationId: ATELIER_NORD_ID,
      role: null,
      scopes: [],
    });
  });

  it('never refuses nor checks a browser session of an organization over the allowance', async () => {
    billingAnswer = () => quotaStatus(true);
    const { server, meter } = await gateway(true);

    const response = await listMembers(server, {
      cookie: `__Host-cw_session=${CAMILLE_ORGANIZATION_TOKEN}`,
    });

    expect(response.status).toBe(200);
    expect(quotaReads).toHaveLength(0);
    expect(meter).not.toHaveBeenCalled();
  });

  it('serves and meters a token under the allowance', async () => {
    billingAnswer = () => quotaStatus(false);
    const { server, meter } = await gateway(true);

    const response = await listMembers(server, { bearer: `Bearer ${MEMBERS_TOKEN}` });

    expect(response.status).toBe(200);
    expect(meter).toHaveBeenCalledExactlyOnceWith({
      organizationId: ATELIER_NORD_ID,
      apiTokenId: MEMBERS_API_TOKEN.apiTokenId,
    });
  });

  it.each([
    [
      'billing.unavailable',
      () =>
        HttpResponse.json(
          {
            type: 'about:blank',
            title: 'Service Unavailable',
            status: 503,
            code: 'billing.unavailable',
          },
          {
            status: 503,
            headers: {
              'Content-Type': 'application/problem+json',
              'Cache-Control': 'private, no-store',
            },
          },
        ),
    ],
    ['a network error', () => HttpResponse.error()],
    [
      'a route the serving release does not serve',
      () =>
        HttpResponse.json(
          { type: 'about:blank', title: 'Not Found', status: 404, code: 'http.not-found' },
          { status: 404, headers: { 'Content-Type': 'application/problem+json' } },
        ),
    ],
  ])('serves and meters a token while Billing answers %s', async (_case, answer) => {
    billingAnswer = answer;
    const { server, meter } = await gateway(true);

    const response = await listMembers(server, { bearer: `Bearer ${MEMBERS_TOKEN}` });

    expect(response.status).toBe(200);
    expect(meter).toHaveBeenCalledOnce();
  });

  it('serves a token when Billing does not answer within the call deadline', async () => {
    billingAnswer = async () => {
      await delay(5_000);
      return quotaStatus(true);
    };
    const { server } = await gateway(true);

    const response = await listMembers(server, { bearer: `Bearer ${MEMBERS_TOKEN}` });

    expect(response.status).toBe(200);
  });

  it('reads no quota status while enforcement is off', async () => {
    billingAnswer = () => quotaStatus(true);
    const { server, meter } = await gateway(false);

    const response = await listMembers(server, { bearer: `Bearer ${MEMBERS_TOKEN}` });

    expect(response.status).toBe(200);
    expect(quotaReads).toHaveLength(0);
    expect(meter).toHaveBeenCalledOnce();
  });
});
