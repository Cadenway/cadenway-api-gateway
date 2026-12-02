import { Writable } from 'node:stream';

import { InternalTokenVerifier, type InternalPrincipal } from '@cadenway/nest-common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import { delay, http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createGatewayApplication } from '../src/gateway-application.js';
import { ATELIER_NORD_ID, CAMILLE } from './support/fake-identity.js';
import { MY_ATELIER_NORD } from './support/fake-organization.js';
import { expectPublicResponse, type SpecMethod } from './support/public-contract.js';
import { redisImage } from './support/redis-image.js';
import {
  ALLOWED_ORIGIN,
  GATEWAY_ISSUER,
  generateSigningKeys,
  testConfig,
} from './support/test-environment.js';

const IDENTITY_URL = 'http://identity-service.test';
const ORGANIZATION_URL = 'http://organization-service.test';
const TASK_URL = 'http://task-service.test';
const BILLING_URL = 'http://billing-service.test';
const OWNER_SESSION = 'owner-session-of-camille';
const ADMIN_SESSION = 'admin-session-of-camille';
const SESSION_ID = '019a6a2e-4b1c-7d3e-8f5a-2c9b7e1d4a61';
const CLIENT_ADDRESS = '198.51.100.7';
const PRIVATE = { 'Cache-Control': 'private, no-store' };
const DELETION_ID = '019a7a10-2b3c-7d4e-8f5a-6b7c8d9e0f11';
const SCHEDULED = { id: DELETION_ID, deleteAt: '2027-01-01T10:00:00Z' };
const SUBSCRIPTION = {
  plan: 'business',
  seats: { used: 16, limit: 20 },
  guestCount: 2,
  storage: { attachmentBytesUsed: 1_240_000_000, limitBytes: 100_000_000_000 },
};

/** A service the gateway calls in these tests. */
type Service = 'identity' | 'organization' | 'task' | 'billing';

/** A call one of the fake services received. */
interface UpstreamCall {
  readonly service: Service;
  readonly method: string;
  readonly path: string;
  readonly headers: Headers;
  readonly body: unknown;
  readonly principal: InternalPrincipal;
}

/** A problem document of an internal service. */
function problem(status: number, code: string, details?: object): Response {
  return HttpResponse.json(
    {
      type: 'about:blank',
      title: 'x',
      status,
      code,
      ...(details === undefined ? {} : { details }),
    },
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  );
}

describe('deletion of an organization through the public gateway', () => {
  const network = setupServer();
  const calls: UpstreamCall[] = [];
  const verifiers = new Map<Service, InternalTokenVerifier>();
  let redis: StartedRedisContainer;
  let app: NestExpressApplication;
  let server: App;
  let organizationAnswer: (call: Request) => Response | Promise<Response>;
  let taskAnswer: () => Response | Promise<Response>;
  let billingAnswer: () => Response | Promise<Response>;
  let recentAuthentication: () => Response;

  async function record(service: Service, call: Request): Promise<void> {
    const text = await call.clone().text();
    const verifier = verifiers.get(service);
    if (verifier === undefined) throw new Error(`No verifier for ${service}.`);
    calls.push({
      service,
      method: call.method,
      path: new URL(call.url).pathname + new URL(call.url).search,
      headers: call.headers,
      body: text === '' ? undefined : (JSON.parse(text) as unknown),
      principal: await verifier.verify(
        (call.headers.get('Authorization') ?? '').replace(/^Bearer /u, ''),
      ),
    });
  }

  async function send(
    method: Exclude<SpecMethod, 'query'>,
    path: string,
    url: string,
    options: {
      readonly session?: string;
      readonly body?: object;
      readonly headers?: Readonly<Record<string, string>>;
    } = {},
  ): Promise<request.Response> {
    let pending = request(server)
      [method](url)
      .set('X-Forwarded-For', CLIENT_ADDRESS)
      .set('Cookie', `__Host-cw_session=${options.session ?? OWNER_SESSION}`);
    if (method !== 'get') pending = pending.set('Origin', ALLOWED_ORIGIN);
    for (const [name, value] of Object.entries(options.headers ?? {})) {
      pending = pending.set(name, value);
    }
    const response = options.body === undefined ? await pending : await pending.send(options.body);
    expectPublicResponse(method, path, response);
    return response;
  }

  const callsTo = (service: Service): UpstreamCall[] =>
    calls.filter((call) => call.service === service);

  beforeAll(async () => {
    const keys = generateSigningKeys();
    for (const [service, audience] of [
      ['identity', 'identity-service'],
      ['organization', 'organization-service'],
      ['task', 'task-service'],
      ['billing', 'billing-service'],
    ] as const) {
      verifiers.set(
        service,
        await InternalTokenVerifier.create({
          audience,
          trustedIssuers: { [GATEWAY_ISSUER]: [keys.publicJwk] },
        }),
      );
    }
    redis = await new RedisContainer(redisImage()).start();
    network.listen({ onUnhandledFrame: 'bypass' });
    network.use(
      http.post(`${IDENTITY_URL}/internal/v1/tokens/introspect`, async ({ request: call }) => {
        const input = (await call.json()) as { readonly token?: string };
        if (input.token !== OWNER_SESSION && input.token !== ADMIN_SESSION) {
          return HttpResponse.json({ active: false });
        }
        return HttpResponse.json({
          active: true,
          tokenType: 'session',
          sessionId: SESSION_ID,
          userId: CAMILLE.id,
          organizationId: ATELIER_NORD_ID,
          role: input.token === OWNER_SESSION ? 'owner' : 'admin',
          scopes: ['tasks:read', 'tasks:write', 'members:read', 'webhooks:manage'],
          expiresAt: '2026-12-08T13:07:00Z',
        });
      }),
      http.get(
        `${IDENTITY_URL}/internal/v1/sessions/:sessionId/recent-authentication`,
        async ({ request: call }) => {
          await record('identity', call);
          return recentAuthentication();
        },
      ),
      http.all(`${ORGANIZATION_URL}/internal/v1/*`, async ({ request: call }) => {
        await record('organization', call);
        return organizationAnswer(call);
      }),
      http.get(
        `${TASK_URL}/internal/v1/organizations/current/counts`,
        async ({ request: call }) => {
          await record('task', call);
          return taskAnswer();
        },
      ),
      http.get(`${BILLING_URL}/internal/v1/billing/subscription`, async ({ request: call }) => {
        await record('billing', call);
        return billingAnswer();
      }),
    );
    app = await createGatewayApplication(
      testConfig(
        {
          REDIS_URL: redis.getConnectionUrl(),
          IDENTITY_SERVICE_URL: IDENTITY_URL,
          ORGANIZATION_SERVICE_URL: ORGANIZATION_URL,
          TASK_SERVICE_URL: TASK_URL,
          BILLING_SERVICE_URL: BILLING_URL,
        },
        keys,
      ),
      new Writable({
        write(_chunk: Buffer, _encoding: BufferEncoding, done: () => void): void {
          done();
        },
      }),
    );
    await app.init();
    server = app.getHttpServer();
  });

  beforeEach(() => {
    calls.length = 0;
    organizationAnswer = () => problem(500, 'unexpected');
    taskAnswer = () => HttpResponse.json({ spaces: 6, tasks: 1284 }, { headers: PRIVATE });
    billingAnswer = () => HttpResponse.json(SUBSCRIPTION, { headers: PRIVATE });
    recentAuthentication = () =>
      HttpResponse.json(
        { authenticatedAt: '2026-11-08T09:56:00Z', expiresAt: '2026-11-08T10:06:00Z' },
        { headers: PRIVATE },
      );
  });

  afterAll(async () => {
    await app.close();
    network.close();
    await redis.stop();
  });

  describe('deletion impact', () => {
    it('asks organization-service first, then task-service and billing-service as the owner', async () => {
      organizationAnswer = () =>
        HttpResponse.json({ members: 16, guests: 2 }, { headers: PRIVATE });

      const response = await send(
        'get',
        '/v1/organization/deletion-impact',
        '/v1/organization/deletion-impact',
      );

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        members: 16,
        guests: 2,
        spaces: 6,
        tasks: 1284,
        storageBytes: 1_240_000_000,
        partial: [],
      });
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(calls[0]?.service).toBe('organization');
      expect(calls[0]?.path).toBe('/internal/v1/organization/deletion-impact');
      expect(calls.map((call) => call.service).sort()).toEqual(['billing', 'organization', 'task']);
      for (const call of calls) {
        expect(call.principal, call.service).toMatchObject({
          actor: { type: 'user', id: CAMILLE.id },
          organizationId: ATELIER_NORD_ID,
          role: 'owner',
        });
      }
    });

    it('answers the parts a slow task-service and a failing billing-service cannot give as partial', async () => {
      organizationAnswer = () =>
        HttpResponse.json({ members: 16, guests: 2 }, { headers: PRIVATE });
      taskAnswer = async () => {
        await delay(1500);
        return HttpResponse.json({ spaces: 6, tasks: 1284 }, { headers: PRIVATE });
      };
      billingAnswer = () => problem(500, 'internal');

      const started = Date.now();
      const response = await send(
        'get',
        '/v1/organization/deletion-impact',
        '/v1/organization/deletion-impact',
      );

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        members: 16,
        guests: 2,
        spaces: null,
        tasks: null,
        storageBytes: null,
        partial: ['content', 'storage'],
      });
      expect(Date.now() - started).toBeLessThan(1500);
    });

    it('relays the refusal of organization-service without calling the other services', async () => {
      organizationAnswer = () => problem(403, 'organization.role-forbidden');

      const response = await send(
        'get',
        '/v1/organization/deletion-impact',
        '/v1/organization/deletion-impact',
        { session: ADMIN_SESSION },
      );

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: 'organization.role-forbidden' });
      expect(callsTo('task')).toHaveLength(0);
      expect(callsTo('billing')).toHaveLength(0);
    });
  });

  describe('scheduling', () => {
    it('checks the recent authentication, then sends the name, key, If-Match and client address once', async () => {
      organizationAnswer = () => HttpResponse.json(SCHEDULED, { status: 202 });

      const response = await send(
        'post',
        '/v1/organization/deletion',
        '/v1/organization/deletion',
        {
          body: { confirmationName: 'Atelier Nord' },
          headers: { 'Idempotency-Key': 'deletion-key-1', 'If-Match': '"7"' },
        },
      );

      expect(response.status).toBe(202);
      expect(response.body).toEqual(SCHEDULED);
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(calls.map((call) => call.service)).toEqual(['identity', 'organization']);
      expect(callsTo('identity')[0]?.path).toBe(
        `/internal/v1/sessions/${SESSION_ID}/recent-authentication`,
      );
      expect(callsTo('identity')[0]?.principal).toMatchObject({
        actor: { type: 'user', id: CAMILLE.id },
        organizationId: null,
        role: null,
      });
      const [call] = callsTo('organization');
      expect(call?.path).toBe('/internal/v1/organization/deletion');
      expect(call?.principal).toMatchObject({ organizationId: ATELIER_NORD_ID, role: 'owner' });
      expect(call?.headers.get('Idempotency-Key')).toBe('deletion-key-1');
      expect(call?.headers.get('If-Match')).toBe('"7"');
      expect(call?.headers.get('X-Forwarded-For')).toBe(CLIENT_ADDRESS);
      expect(call?.body).toEqual({ confirmationName: 'Atelier Nord' });
    });

    it('never retries the scheduling after a 503 of organization-service', async () => {
      organizationAnswer = () => new HttpResponse(null, { status: 503 });

      const response = await send(
        'post',
        '/v1/organization/deletion',
        '/v1/organization/deletion',
        {
          body: { confirmationName: 'Atelier Nord' },
          headers: { 'Idempotency-Key': 'deletion-key-2' },
        },
      );

      expect(response.status).toBe(503);
      expect(callsTo('organization')).toHaveLength(1);
    });

    it('refuses a stale session with 403 auth.reauthentication-required, never calling organization-service', async () => {
      recentAuthentication = () =>
        problem(403, 'auth.reauthentication-required', { methods: ['password'] });

      const response = await send(
        'post',
        '/v1/organization/deletion',
        '/v1/organization/deletion',
        {
          body: { confirmationName: 'Atelier Nord' },
          headers: { 'Idempotency-Key': 'deletion-key-3' },
        },
      );

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({
        code: 'auth.reauthentication-required',
        details: { methods: ['password'] },
      });
      expect(callsTo('organization')).toHaveLength(0);
    });

    it('refuses an admin before any recent authentication', async () => {
      const response = await send(
        'post',
        '/v1/organization/deletion',
        '/v1/organization/deletion',
        {
          session: ADMIN_SESSION,
          body: { confirmationName: 'Atelier Nord' },
          headers: { 'Idempotency-Key': 'deletion-key-4' },
        },
      );

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: 'organization.role-forbidden' });
      expect(calls).toHaveLength(0);
    });

    it('relays a deletion already pending with its date', async () => {
      organizationAnswer = () =>
        problem(409, 'organization.deletion-scheduled', { deleteAt: SCHEDULED.deleteAt });

      const response = await send(
        'post',
        '/v1/organization/deletion',
        '/v1/organization/deletion',
        {
          body: { confirmationName: 'Atelier Nord' },
          headers: { 'Idempotency-Key': 'deletion-key-5' },
        },
      );

      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({
        code: 'organization.deletion-scheduled',
        title: 'La suppression de cette organisation est déjà programmée.',
        details: { deleteAt: SCHEDULED.deleteAt },
      });
    });
  });

  describe('account routes', () => {
    it('lists and cancels for the user, without the organization the session selected', async () => {
      organizationAnswer = (call) =>
        call.method === 'GET'
          ? HttpResponse.json({
              items: [
                {
                  id: DELETION_ID,
                  organizationId: ATELIER_NORD_ID,
                  name: 'Atelier Nord',
                  slug: 'atelier-nord',
                  deleteAt: SCHEDULED.deleteAt,
                },
              ],
              nextCursor: null,
            })
          : new HttpResponse(null, { status: 204 });

      const listed = await send(
        'get',
        '/v1/me/organization-deletions',
        '/v1/me/organization-deletions?limit=20',
      );
      const cancelled = await send(
        'post',
        '/v1/me/organization-deletions/{deletionId}/cancellation',
        `/v1/me/organization-deletions/${DELETION_ID}/cancellation`,
        { body: {} },
      );

      expect([listed.status, cancelled.status]).toEqual([200, 204]);
      expect(listed.headers['cache-control']).toBe('private, no-store');
      expect(cancelled.headers['cache-control']).toBe('private, no-store');
      expect(callsTo('organization').map((call) => call.path)).toEqual([
        `/internal/v1/users/${CAMILLE.id}/organization-deletions?limit=20`,
        `/internal/v1/users/${CAMILLE.id}/organization-deletions/${DELETION_ID}/cancellation`,
      ]);
      for (const call of callsTo('organization')) {
        expect(call.principal, call.path).toMatchObject({
          actor: { type: 'user', id: CAMILLE.id },
          organizationId: null,
          role: null,
        });
      }
      expect(callsTo('identity')).toHaveLength(0);
      expect(callsTo('organization')[1]?.headers.get('X-Forwarded-For')).toBe(CLIENT_ADDRESS);
    });

    it('relays a deletion that can no longer be cancelled', async () => {
      organizationAnswer = () => problem(404, 'organization-deletion.not-found');

      const response = await send(
        'post',
        '/v1/me/organization-deletions/{deletionId}/cancellation',
        `/v1/me/organization-deletions/${DELETION_ID}/cancellation`,
        { body: {} },
      );

      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({
        code: 'organization-deletion.not-found',
        title: 'Cette suppression n’est plus annulable.',
      });
      expect(callsTo('organization')).toHaveLength(1);
    });

    it('keeps the pending deletion of the owner entry in the picker', async () => {
      const deletion = { id: DELETION_ID, deleteAt: SCHEDULED.deleteAt };
      organizationAnswer = () =>
        HttpResponse.json({ items: [{ ...MY_ATELIER_NORD, deletion }], nextCursor: null });

      const response = await send('get', '/v1/organizations', '/v1/organizations');

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        items: [{ ...MY_ATELIER_NORD, deletion }],
        nextCursor: null,
      });
    });
  });

  describe('rollout', () => {
    it.each([
      ['get', '/v1/organization/deletion-impact', '/v1/organization/deletion-impact', undefined],
      [
        'post',
        '/v1/organization/deletion',
        '/v1/organization/deletion',
        { confirmationName: 'Atelier Nord' },
      ],
      ['get', '/v1/me/organization-deletions', '/v1/me/organization-deletions', undefined],
      [
        'post',
        '/v1/me/organization-deletions/{deletionId}/cancellation',
        `/v1/me/organization-deletions/${DELETION_ID}/cancellation`,
        {},
      ],
    ] as const)(
      '%s %s answers 503 upstream.unavailable with Retry-After while organization-service does not serve it',
      async (method, path, url, body) => {
        organizationAnswer = () => problem(404, 'http.not-found');

        const response = await send(method, path, url, {
          ...(body === undefined ? {} : { body }),
          headers: { 'Idempotency-Key': 'deletion-key-rollout' },
        });

        expect(response.status).toBe(503);
        expect(response.body).toMatchObject({
          code: 'upstream.unavailable',
          details: { service: 'organization-service' },
        });
        expect(response.headers['retry-after']).toBe('10');
        expect(callsTo('organization')).toHaveLength(1);
        expect(callsTo('task')).toHaveLength(0);
        expect(callsTo('billing')).toHaveLength(0);
      },
    );
  });
});
