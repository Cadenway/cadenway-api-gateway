import { Writable } from 'node:stream';

import type { NestExpressApplication } from '@nestjs/platform-express';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createGatewayApplication } from '../src/gateway-application.js';
import { ATELIER_NORD_ID, CAMILLE } from './support/fake-identity.js';
import { ATELIER_NORD } from './support/fake-organization.js';
import { expectPublicResponse } from './support/public-contract.js';
import { redisImage } from './support/redis-image.js';
import { ALLOWED_ORIGIN, generateSigningKeys, testConfig } from './support/test-environment.js';

const IDENTITY_URL = 'http://identity-service.test';
const ORGANIZATION_URL = 'http://organization-service.test';
const SESSION = 'session-of-camille';
const SESSION_ID = '019a6a2e-4b1c-7d3e-8f5a-2c9b7e1d4a61';
const KEY = '019afb2c-4d1e-7a3b-8c5d-6e7f8a9b0c1d';
const CREATION = { name: 'Atelier Nord', inviteEmails: [] };
const CREATED = { organization: { ...ATELIER_NORD, version: 1 }, invitations: [] };

/** A call the fake organization-service received. */
interface OrganizationCall {
  readonly path: string;
  readonly idempotencyKey: string | null;
}

/** A problem document of organization-service, with the headers of its answer. */
function problem(
  status: number,
  code: string,
  headers: Readonly<Record<string, string>> = {},
  details?: object,
): Response {
  return HttpResponse.json(
    {
      type: 'about:blank',
      title: 'x',
      status,
      code,
      ...(details === undefined ? {} : { details }),
    },
    { status, headers: { 'Content-Type': 'application/problem+json', ...headers } },
  );
}

describe('keyed organization creation through the public gateway', () => {
  const network = setupServer();
  const calls: OrganizationCall[] = [];
  let redis: StartedRedisContainer;
  let app: NestExpressApplication;
  let server: App;
  let organizationAnswer: () => Response;

  /** Sends `POST /v1/organizations` from the web application, with or without a key. */
  async function create(key?: string): Promise<request.Response> {
    let pending = request(server)
      .post('/v1/organizations')
      .set('Cookie', `__Host-cw_session=${SESSION}`)
      .set('Origin', ALLOWED_ORIGIN);
    if (key !== undefined) pending = pending.set('Idempotency-Key', key);
    const response = await pending.send(CREATION);
    expectPublicResponse('post', '/v1/organizations', response, ['Idempotency-Key-Status']);
    return response;
  }

  beforeAll(async () => {
    const keys = generateSigningKeys();
    redis = await new RedisContainer(redisImage()).start();
    network.listen({ onUnhandledFrame: 'bypass' });
    network.use(
      http.post(`${IDENTITY_URL}/internal/v1/tokens/introspect`, async ({ request: call }) => {
        const input = (await call.json()) as { readonly token?: string };
        return input.token === SESSION
          ? HttpResponse.json({
              active: true,
              tokenType: 'session',
              sessionId: SESSION_ID,
              userId: CAMILLE.id,
              organizationId: ATELIER_NORD_ID,
              role: 'owner',
              scopes: ['tasks:read', 'tasks:write', 'members:read', 'webhooks:manage'],
              expiresAt: '2026-12-08T13:07:00Z',
            })
          : HttpResponse.json({ active: false });
      }),
      http.all(`${ORGANIZATION_URL}/internal/v1/*`, ({ request: call }) => {
        calls.push({
          path: new URL(call.url).pathname,
          idempotencyKey: call.headers.get('Idempotency-Key'),
        });
        return organizationAnswer();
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
  });

  afterAll(async () => {
    await app.close();
    network.close();
    await redis.stop();
  });

  it('keeps the plain creation, without the key status, when no key is sent', async () => {
    organizationAnswer = () => HttpResponse.json(CREATED, { status: 201 });

    const response = await create();

    expect(response.status).toBe(201);
    expect(response.headers['idempotency-key-status']).toBeUndefined();
    expect(calls).toEqual([{ path: '/internal/v1/organizations', idempotencyKey: null }]);
  });

  it('passes a recorded refusal, then its replay, with Idempotency-Key-Status intact', async () => {
    let attempt = 0;
    organizationAnswer = () => {
      attempt += 1;
      return problem(
        409,
        'organization.slug-taken',
        { 'Idempotency-Key-Status': attempt === 1 ? 'refused' : 'replayed' },
        { slug: 'atelier-nord' },
      );
    };

    const first = await create(KEY);
    const second = await create(KEY);

    for (const [response, keyStatus] of [
      [first, 'refused'],
      [second, 'replayed'],
    ] as const) {
      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({
        code: 'organization.slug-taken',
        details: { slug: 'atelier-nord' },
      });
      expect(response.headers['idempotency-key-status']).toBe(keyStatus);
      expect(response.headers['access-control-expose-headers']).toContain('Idempotency-Key-Status');
    }
    expect(calls).toEqual([
      { path: '/internal/v1/organization-creations', idempotencyKey: KEY },
      { path: '/internal/v1/organization-creations', idempotencyKey: KEY },
    ]);
  });

  it('passes the 201 and the Retry-After of a refusal as organization-service sent them', async () => {
    organizationAnswer = () =>
      HttpResponse.json(CREATED, {
        status: 201,
        headers: { 'Idempotency-Key-Status': 'recorded', ETag: '"1"' },
      });
    const created = await create(KEY);

    organizationAnswer = () =>
      problem(
        429,
        'organization.keyed-creation-limit-reached',
        { 'Idempotency-Key-Status': 'refused', 'Retry-After': '120' },
        { nextAvailableAt: new Date(Date.now() + 3_600_000).toISOString() },
      );
    const limited = await create(KEY);

    expect(created.status).toBe(201);
    expect(created.headers['idempotency-key-status']).toBe('recorded');
    expect(limited.status).toBe(429);
    expect(limited.headers['idempotency-key-status']).toBe('refused');
    expect(limited.headers['retry-after']).toBe('120');
  });

  it.each([
    ['a release without the keyed route', () => problem(404, 'http.not-found')],
    ['a refusal of its internal token guard', () => problem(403, 'auth.issuer-not-allowed')],
    ['a 400 of its validation', () => problem(400, 'request.invalid')],
    ['a server error', () => problem(500, 'internal.unexpected')],
    ['a 201 without the header', () => HttpResponse.json(CREATED, { status: 201 })],
  ])(
    'answers %s as 503 upstream.unavailable with Retry-After, without the key status, called once',
    async (_name, answer) => {
      organizationAnswer = answer;

      const response = await create(KEY);

      expect(response.status).toBe(503);
      expect(response.body).toMatchObject({
        code: 'upstream.unavailable',
        details: { service: 'organization-service' },
      });
      expect(response.headers['retry-after']).toBe('10');
      expect(response.headers['idempotency-key-status']).toBeUndefined();
      expect(calls).toEqual([{ path: '/internal/v1/organization-creations', idempotencyKey: KEY }]);
    },
  );
});
