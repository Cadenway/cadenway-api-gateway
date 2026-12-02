import { Writable } from 'node:stream';

import { InternalTokenVerifier, type InternalPrincipal } from '@cadenway/nest-common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createGatewayApplication } from '../src/gateway-application.js';
import { ATELIER_NORD_ID, CAMILLE } from './support/fake-identity.js';
import {
  ATELIER_NORD_AUDIT_PAGE,
  ATELIER_NORD_LINK,
  ATELIER_NORD_LINK_PREVIEW,
  INES,
  PENDING_TRANSFER,
} from './support/fake-organization.js';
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
const OWNER_SESSION = 'owner-session-of-camille';
const ADMIN_SESSION = 'admin-session-of-camille';
const SESSION_ID = '019a6a2e-4b1c-7d3e-8f5a-2c9b7e1d4a61';
const CLIENT_ADDRESS = '198.51.100.7';
const PRIVATE = { 'Cache-Control': 'private, no-store' };
const CSV =
  '"Date";"Auteur";"Action";"Cible";"Adresse IP"\n' +
  '"2026-11-07T18:03:00Z";"Camille Martin";"a changé le rôle de Inès Robert";"Membre → Administratrice";"192.0.2.14"\n';

/** A call one of the fake services received. */
interface UpstreamCall {
  readonly service: 'identity' | 'organization';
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

describe('organization administration through the public gateway', () => {
  const network = setupServer();
  const calls: UpstreamCall[] = [];
  let identityVerifier: InternalTokenVerifier;
  let organizationVerifier: InternalTokenVerifier;
  let redis: StartedRedisContainer;
  let app: NestExpressApplication;
  let server: App;
  let organizationAnswer: (call: Request) => Response | Promise<Response>;
  let recentAuthentication: () => Response;

  async function record(
    service: UpstreamCall['service'],
    call: Request,
    verifier: InternalTokenVerifier,
  ): Promise<void> {
    const text = await call.clone().text();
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
      readonly session?: string | null;
      readonly body?: object;
      readonly headers?: Readonly<Record<string, string>>;
      readonly origin?: string | null;
    } = {},
  ): Promise<request.Response> {
    let pending = request(server)[method](url).set('X-Forwarded-For', CLIENT_ADDRESS);
    if (options.session !== null) {
      pending = pending.set('Cookie', `__Host-cw_session=${options.session ?? OWNER_SESSION}`);
    }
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

  const organizationCalls = (): UpstreamCall[] =>
    calls.filter((call) => call.service === 'organization');
  const identityCalls = (path: string): UpstreamCall[] =>
    calls.filter((call) => call.service === 'identity' && call.path.startsWith(path));

  beforeAll(async () => {
    const keys = generateSigningKeys();
    identityVerifier = await InternalTokenVerifier.create({
      audience: 'identity-service',
      trustedIssuers: { [GATEWAY_ISSUER]: [keys.publicJwk] },
    });
    organizationVerifier = await InternalTokenVerifier.create({
      audience: 'organization-service',
      trustedIssuers: { [GATEWAY_ISSUER]: [keys.publicJwk] },
    });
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
          await record('identity', call, identityVerifier);
          return recentAuthentication();
        },
      ),
      http.all(`${ORGANIZATION_URL}/internal/v1/*`, async ({ request: call }) => {
        await record('organization', call, organizationVerifier);
        return organizationAnswer(call);
      }),
    );
    app = await createGatewayApplication(
      testConfig(
        {
          REDIS_URL: redis.getConnectionUrl(),
          IDENTITY_SERVICE_URL: IDENTITY_URL,
          ORGANIZATION_SERVICE_URL: ORGANIZATION_URL,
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

  describe('audit log', () => {
    it('relays the filters and the cursor as the user of the session, with the client address', async () => {
      organizationAnswer = () => HttpResponse.json(ATELIER_NORD_AUDIT_PAGE, { headers: PRIVATE });

      const response = await send(
        'get',
        '/v1/organization/audit-log',
        '/v1/organization/audit-log?category=members,invitations&cursor=opaque&limit=10',
      );

      expect(response.status).toBe(200);
      expect(response.body).toEqual(ATELIER_NORD_AUDIT_PAGE);
      expect(response.headers['cache-control']).toBe('private, no-store');
      const [call] = organizationCalls();
      expect(call?.path).toBe(
        '/internal/v1/audit-log?category=members%2Cinvitations&cursor=opaque&limit=10',
      );
      expect(call?.principal).toMatchObject({
        actor: { type: 'user', id: CAMILLE.id },
        organizationId: ATELIER_NORD_ID,
      });
      expect(call?.headers.get('X-Forwarded-For')).toBe(CLIENT_ADDRESS);
    });

    it('relays a monthly API call allowance entry with its metric and period start unchanged', async () => {
      const page = {
        items: [
          {
            id: '019a6f20-7a1b-7c2d-8e3f-4a5b6c7d8e09',
            occurredAt: '2026-12-21T09:14:00Z',
            category: 'billing',
            action: 'quota.threshold-reached',
            actor: { type: 'system', id: 'billing-service', name: null },
            target: { type: 'quota', id: 'api-calls', label: null },
            ipAddress: null,
            details: {
              metric: 'api-calls',
              thresholdPercent: 80,
              periodStart: '2026-12-01T00:00:00Z',
            },
          },
        ],
        nextCursor: null,
        retentionDays: 90,
      };
      organizationAnswer = () => HttpResponse.json(page, { headers: PRIVATE });

      const response = await send(
        'get',
        '/v1/organization/audit-log',
        '/v1/organization/audit-log?category=billing',
      );

      expect(response.status).toBe(200);
      expect(response.body).toEqual(page);
    });

    it('streams the CSV export with the filename and cache policy of organization-service', async () => {
      organizationAnswer = () =>
        new HttpResponse(CSV, {
          headers: {
            ...PRIVATE,
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="atelier-nord-audit-log-2026-11-08.csv"',
          },
        });

      const response = await send(
        'get',
        '/v1/organization/audit-log/export',
        '/v1/organization/audit-log/export?category=members',
      );

      expect(response.status).toBe(200);
      expect(response.text).toBe(CSV);
      expect(response.headers['content-type']).toBe('text/csv; charset=utf-8');
      expect(response.headers['content-disposition']).toBe(
        'attachment; filename="atelier-nord-audit-log-2026-11-08.csv"',
      );
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(organizationCalls()[0]?.headers.get('Accept')).toBe('text/csv');
    });

    it('answers 503 as a problem when the CSV stream fails before its first byte', async () => {
      organizationAnswer = () =>
        new HttpResponse(
          new ReadableStream<Uint8Array>({
            async pull(controller): Promise<void> {
              await new Promise((resolve) => setTimeout(resolve, 20));
              controller.error(new Error('organization-service lost the export'));
            },
          }),
          {
            headers: {
              ...PRIVATE,
              'Content-Type': 'text/csv; charset=utf-8',
              'Content-Disposition': 'attachment; filename="atelier-nord-audit-log-2026-11-08.csv"',
            },
          },
        );

      const response = await send(
        'get',
        '/v1/organization/audit-log/export',
        '/v1/organization/audit-log/export',
      );

      // The mocked network may surface the failure at the call (`upstream.unreachable`) or at the
      // first read (`upstream.failed`); either way the answer is a problem, never a reset. The
      // route spec of the controller covers a failure of the first read exactly.
      expect(response.status).toBe(503);
      expect(response.body).toMatchObject({ details: { service: 'organization-service' } });
      expect(['upstream.failed', 'upstream.unreachable']).toContain(
        (response.body as { readonly code?: string }).code,
      );
      expect(response.headers['content-disposition']).toBeUndefined();
      expect(response.headers['cache-control']).toBe('private, no-store');
    });

    it('answers the row limit as a problem, without any CSV', async () => {
      organizationAnswer = () =>
        problem(422, 'audit-log.export-row-limit-reached', { maxRows: 10000 });

      const response = await send(
        'get',
        '/v1/organization/audit-log/export',
        '/v1/organization/audit-log/export',
      );

      expect(response.status).toBe(422);
      expect(response.body).toMatchObject({
        code: 'audit-log.export-row-limit-reached',
        details: { maxRows: 10000 },
      });
      expect(response.headers['content-disposition']).toBeUndefined();
      expect(response.headers['cache-control']).toBe('private, no-store');
    });

    it('answers 503 upstream.unavailable with Retry-After while organization-service does not serve the route', async () => {
      organizationAnswer = () => problem(404, 'http.not-found');

      const response = await send(
        'get',
        '/v1/organization/audit-log',
        '/v1/organization/audit-log',
      );

      expect(response.status).toBe(503);
      expect(response.body).toMatchObject({
        code: 'upstream.unavailable',
        details: { service: 'organization-service' },
      });
      expect(response.headers['retry-after']).toBe('10');
    });
  });

  describe('invitation link', () => {
    it('creates the link with Idempotency-Key and the client address forwarded', async () => {
      organizationAnswer = () =>
        HttpResponse.json(ATELIER_NORD_LINK, { status: 201, headers: PRIVATE });

      const response = await send(
        'post',
        '/v1/organization/invitation-link',
        '/v1/organization/invitation-link',
        { body: { validityDays: 7 }, headers: { 'Idempotency-Key': 'link-key-1' } },
      );

      expect(response.status).toBe(201);
      expect(response.headers.location).toBe('/v1/organization/invitation-link');
      expect(response.headers['cache-control']).toBe('private, no-store');
      const [call] = organizationCalls();
      expect(call?.method).toBe('POST');
      expect(call?.headers.get('Idempotency-Key')).toBe('link-key-1');
      expect(call?.headers.get('X-Forwarded-For')).toBe(CLIENT_ADDRESS);
      expect(call?.body).toEqual({ validityDays: 7 });
    });

    it.each([
      ['/v1/organization/invitation-link', { validityDays: 7 }],
      ['/v1/organization/invitation-link/regenerate', {}],
    ])(
      'relays the organization write limit of %s with Retry-After and nextAvailableAt',
      async (path, body) => {
        const nextAvailableAt = new Date(Date.now() + 90_000).toISOString();
        organizationAnswer = () =>
          problem(429, 'rate-limit.exceeded', { nextAvailableAt, service: 'internal' });

        const response = await send('post', path, path, {
          body,
          headers: { 'Idempotency-Key': 'link-key-limited' },
        });

        expect(response.status).toBe(429);
        expect(response.body).toMatchObject({
          code: 'rate-limit.exceeded',
          title: 'Trop de requêtes : réessayez dans un instant.',
          details: { nextAvailableAt },
        });
        expect(response.body).not.toHaveProperty('details.service');
        expect(Number(response.headers['retry-after'])).toBeGreaterThanOrEqual(89);
        expect(Number(response.headers['retry-after'])).toBeLessThanOrEqual(90);
        expect(response.headers['cache-control']).toBe('private, no-store');
        expect(organizationCalls()).toHaveLength(1);
      },
    );

    it('forwards one trusted address, never the hops a client wrote itself', async () => {
      organizationAnswer = () => new HttpResponse(null, { status: 204 });

      const response = await request(server)
        .delete('/v1/organization/invitation-link')
        .set('Cookie', `__Host-cw_session=${OWNER_SESSION}`)
        .set('Origin', ALLOWED_ORIGIN)
        .set('X-Forwarded-For', `203.0.113.66, ${CLIENT_ADDRESS}`);

      expect(response.status).toBe(204);
      expect(organizationCalls()[0]?.headers.get('X-Forwarded-For')).toBe(CLIENT_ADDRESS);
    });

    it('inspects a token without a session, as the actor anonymous, uncached', async () => {
      organizationAnswer = () => HttpResponse.json(ATELIER_NORD_LINK_PREVIEW);

      const response = await send(
        'post',
        '/v1/invitation-links/inspection',
        '/v1/invitation-links/inspection',
        { session: 'a-stale-cookie', body: { token: ATELIER_NORD_LINK.token } },
      );

      expect(response.status).toBe(200);
      expect(response.body).toEqual(ATELIER_NORD_LINK_PREVIEW);
      expect(response.headers['cache-control']).toBe('no-store');
      const [call] = organizationCalls();
      expect(call?.path).toBe('/internal/v1/invitation-links/inspection');
      expect(call?.principal).toMatchObject({
        actor: { type: 'anonymous', id: null },
        organizationId: null,
      });
      expect(call?.body).toEqual({ token: ATELIER_NORD_LINK.token });
      expect(call?.headers.get('X-Forwarded-For')).toBe(CLIENT_ADDRESS);
    });

    it('refuses an inspection from another site before any call', async () => {
      const response = await send(
        'post',
        '/v1/invitation-links/inspection',
        '/v1/invitation-links/inspection',
        { session: null, origin: 'https://elsewhere.example', body: { token: 'x' } },
      );

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: 'auth.csrf-rejected' });
      expect(response.headers['cache-control']).toBe('no-store');
      expect(organizationCalls()).toHaveLength(0);
    });

    it('answers a malformed inspection body privately, before any call', async () => {
      const response = await request(server)
        .post('/v1/invitation-links/inspection')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Content-Type', 'application/json')
        .send('{"token":');

      expect(response.status).toBe(400);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(organizationCalls()).toHaveLength(0);
    });
  });

  describe('transfer of ownership', () => {
    it('checks the recent authentication, then relays the key, If-Match and client address', async () => {
      organizationAnswer = () => HttpResponse.json(PENDING_TRANSFER, { status: 201 });

      const response = await send(
        'post',
        '/v1/organization/ownership-transfer',
        '/v1/organization/ownership-transfer',
        {
          body: { memberId: INES.id },
          headers: { 'Idempotency-Key': 'transfer-key-1', 'If-Match': '"3"' },
        },
      );

      expect(response.status).toBe(201);
      expect(response.body).toEqual(PENDING_TRANSFER);
      expect(response.headers.location).toBe('/v1/organization/ownership-transfer');
      expect(calls.map((call) => call.service)).toEqual(['identity', 'organization']);
      expect(identityCalls('/internal/v1/sessions/')[0]?.path).toBe(
        `/internal/v1/sessions/${SESSION_ID}/recent-authentication`,
      );
      // The session has Atelier Nord selected; the check is signed for the user alone.
      expect(identityCalls('/internal/v1/sessions/')[0]?.principal).toMatchObject({
        actor: { type: 'user', id: CAMILLE.id },
        organizationId: null,
        role: null,
      });
      expect(organizationCalls()[0]?.principal).toMatchObject({
        organizationId: ATELIER_NORD_ID,
        role: 'owner',
      });
      const [call] = organizationCalls();
      expect(call?.headers.get('Idempotency-Key')).toBe('transfer-key-1');
      expect(call?.headers.get('If-Match')).toBe('"3"');
      expect(call?.headers.get('X-Forwarded-For')).toBe(CLIENT_ADDRESS);
      expect(call?.body).toEqual({ memberId: INES.id });
    });

    it('relays the transfer request limit of organization-service with Retry-After', async () => {
      const nextAvailableAt = new Date(Date.now() + 30_000).toISOString();
      organizationAnswer = () => problem(429, 'rate-limit.exceeded', { nextAvailableAt });

      const response = await send(
        'post',
        '/v1/organization/ownership-transfer',
        '/v1/organization/ownership-transfer',
        { body: { memberId: INES.id }, headers: { 'Idempotency-Key': 'transfer-key-limited' } },
      );

      expect(response.status).toBe(429);
      expect(response.body).toMatchObject({
        code: 'rate-limit.exceeded',
        details: { nextAvailableAt },
      });
      expect(Number(response.headers['retry-after'])).toBeGreaterThanOrEqual(29);
      expect(Number(response.headers['retry-after'])).toBeLessThanOrEqual(30);
      expect(organizationCalls()).toHaveLength(1);
    });

    it('refuses a caller who is not the owner before any recent authentication', async () => {
      const response = await send(
        'post',
        '/v1/organization/ownership-transfer',
        '/v1/organization/ownership-transfer',
        {
          session: ADMIN_SESSION,
          body: { memberId: INES.id },
          headers: { 'Idempotency-Key': 'transfer-key-2' },
        },
      );

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: 'organization.role-forbidden' });
      expect(calls).toHaveLength(0);
    });

    it('refuses a stale session with 403 auth.reauthentication-required, never calling organization-service', async () => {
      recentAuthentication = () =>
        problem(403, 'auth.reauthentication-required', { methods: ['password'] });

      const response = await send(
        'post',
        '/v1/organization/ownership-transfer',
        '/v1/organization/ownership-transfer',
        { body: { memberId: INES.id }, headers: { 'Idempotency-Key': 'transfer-key-3' } },
      );

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({
        code: 'auth.reauthentication-required',
        title: 'Confirmez votre identité pour continuer.',
        details: { methods: ['password'] },
      });
      expect(organizationCalls()).toHaveLength(0);
    });

    it('answers 503 upstream.unavailable while organization-service has not enabled transfers', async () => {
      organizationAnswer = () => problem(404, 'http.not-found');

      const response = await send(
        'get',
        '/v1/me/ownership-transfers',
        '/v1/me/ownership-transfers',
      );

      expect(response.status).toBe(503);
      expect(response.body).toMatchObject({
        code: 'upstream.unavailable',
        details: { service: 'organization-service' },
      });
    });

    it('accepts a transfer for the user of the session, with the client address', async () => {
      organizationAnswer = () =>
        HttpResponse.json({
          ...PENDING_TRANSFER,
          status: 'accepted',
          answeredAt: '2026-11-09T08:00:00Z',
        });

      const response = await send(
        'post',
        '/v1/me/ownership-transfers/{transferId}/accept',
        `/v1/me/ownership-transfers/${PENDING_TRANSFER.id}/accept`,
        { body: {} },
      );

      expect(response.status).toBe(200);
      const [call] = organizationCalls();
      expect(call?.path).toBe(
        `/internal/v1/users/${CAMILLE.id}/ownership-transfers/${PENDING_TRANSFER.id}/accept`,
      );
      expect(call?.headers.get('X-Forwarded-For')).toBe(CLIENT_ADDRESS);
    });
  });

  describe('account routes', () => {
    it('signs the four account calls for the user without the organization the session selected', async () => {
      const transferPath = `/v1/me/ownership-transfers/${PENDING_TRANSFER.id}`;
      organizationAnswer = (call) => {
        const path = new URL(call.url).pathname;
        if (path.endsWith('/ownership-transfers')) {
          return HttpResponse.json({ items: [], nextCursor: null });
        }
        if (path.endsWith('/accept')) {
          return HttpResponse.json({
            ...PENDING_TRANSFER,
            status: 'accepted',
            answeredAt: '2026-11-09T08:00:00Z',
          });
        }
        if (path.endsWith('/decline')) return new HttpResponse(null, { status: 204 });
        return HttpResponse.json({
          id: ATELIER_NORD_ID,
          name: 'Atelier Nord',
          slug: 'atelier-nord',
          role: 'member',
          memberCount: 19,
          plan: 'free',
          joinedAt: '2026-11-09T10:30:00Z',
        });
      };

      const answers = [
        await send('get', '/v1/me/ownership-transfers', '/v1/me/ownership-transfers'),
        await send(
          'post',
          '/v1/me/ownership-transfers/{transferId}/accept',
          `${transferPath}/accept`,
          { body: {} },
        ),
        await send(
          'post',
          '/v1/me/ownership-transfers/{transferId}/decline',
          `${transferPath}/decline`,
          { body: {} },
        ),
        await send('post', '/v1/invitation-links/acceptance', '/v1/invitation-links/acceptance', {
          body: { token: ATELIER_NORD_LINK.token },
        }),
      ];

      expect(answers.map((answer) => answer.status)).toEqual([200, 200, 204, 200]);
      expect(organizationCalls().map((call) => call.path)).toEqual([
        `/internal/v1/users/${CAMILLE.id}/ownership-transfers?limit=50`,
        `/internal/v1/users/${CAMILLE.id}/ownership-transfers/${PENDING_TRANSFER.id}/accept`,
        `/internal/v1/users/${CAMILLE.id}/ownership-transfers/${PENDING_TRANSFER.id}/decline`,
        `/internal/v1/users/${CAMILLE.id}/invitation-links/acceptance`,
      ]);
      for (const call of organizationCalls()) {
        expect(call.principal, call.path).toMatchObject({
          actor: { type: 'user', id: CAMILLE.id },
          organizationId: null,
          role: null,
        });
      }
    });

    it('keeps every answer of the received transfers private, errors included', async () => {
      organizationAnswer = () => problem(404, 'ownership-transfer.not-found');

      const listed = await send('get', '/v1/me/ownership-transfers', '/v1/me/ownership-transfers', {
        session: null,
      });
      const missing = await send(
        'post',
        '/v1/me/ownership-transfers/{transferId}/decline',
        `/v1/me/ownership-transfers/${PENDING_TRANSFER.id}/decline`,
        { body: {} },
      );

      expect([listed.status, missing.status]).toEqual([401, 404]);
      expect(listed.headers['cache-control']).toBe('private, no-store');
      expect(missing.headers['cache-control']).toBe('private, no-store');
    });
  });
});
