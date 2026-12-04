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
import { expectPublicResponse, type SpecMethod } from './support/public-contract.js';
import { redisImage } from './support/redis-image.js';
import {
  ALLOWED_ORIGIN,
  GATEWAY_ISSUER,
  generateSigningKeys,
  testConfig,
} from './support/test-environment.js';

const IDENTITY_URL = 'http://identity-service.test';
const SESSION = 'session-of-camille-in-atelier-nord';
const SESSION_ID = '019a6a2e-4b1c-7d3e-8f5a-2c9b7e1d4a61';
const SIGN_IN_CONTINUATION = `${ALLOWED_ORIGIN}/auth/federated/continue`;
const LINK_CONTINUATION = `${ALLOWED_ORIGIN}/account/security/sign-in-providers/continue`;
const AUTHORIZATION_URL = 'https://github.com/login/oauth/authorize';
const BINDING = 'ExampleOnlyFederatedBrowserBinding0000000000';
const RECEIPT = 'ExampleOnlyFederatedReceiptToken000000000000';
const STATE = 'ExampleOnlyFederatedState000000000000000000';
const CODE = 'example-github-code';
const CLIENT_ADDRESS = '198.51.100.7';
const LINK = {
  provider: 'github',
  accountLabel: '@cmartin',
  enabled: true,
  linkedAt: '2026-11-09T13:24:00Z',
  lastUsedAt: null,
};

/** A call the fake identity-service received, with its verified internal token. */
interface IdentityCall {
  readonly method: string;
  readonly path: string;
  readonly body: unknown;
  readonly principal: InternalPrincipal;
}

/** A problem document of identity-service. */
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

describe('sign-in providers against identity-service over HTTP', () => {
  const network = setupServer();
  const calls: IdentityCall[] = [];
  let verifier: InternalTokenVerifier;
  let redis: StartedRedisContainer;
  let app: NestExpressApplication;
  let server: App;
  /** Answers every sign-in provider and federated call of identity-service. */
  let identityAnswer: (call: Request) => Response | Promise<Response>;

  async function record(call: Request): Promise<void> {
    const text = await call.clone().text();
    calls.push({
      method: call.method,
      path: new URL(call.url).pathname,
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
    options: { readonly body?: object; readonly cookies?: readonly string[] } = {},
  ): Promise<request.Response> {
    let pending = request(server)
      [method](url)
      .set('X-Forwarded-For', CLIENT_ADDRESS)
      .set('Cookie', [`__Host-cw_session=${SESSION}`, ...(options.cookies ?? [])].join('; '));
    if (method !== 'get') pending = pending.set('Origin', ALLOWED_ORIGIN);
    const response = options.body === undefined ? await pending : await pending.send(options.body);
    expectPublicResponse(method, path, response);
    return response;
  }

  beforeAll(async () => {
    const keys = generateSigningKeys();
    verifier = await InternalTokenVerifier.create({
      audience: 'identity-service',
      trustedIssuers: { [GATEWAY_ISSUER]: [keys.publicJwk] },
    });
    redis = await new RedisContainer(redisImage()).start();
    network.listen({ onUnhandledFrame: 'bypass' });
    network.use(
      http.post(`${IDENTITY_URL}/internal/v1/tokens/introspect`, async ({ request: call }) => {
        await record(call);
        const input = (await call.json()) as { readonly token?: string };
        if (input.token !== SESSION) return HttpResponse.json({ active: false });
        return HttpResponse.json({
          active: true,
          tokenType: 'session',
          sessionId: SESSION_ID,
          userId: CAMILLE.id,
          organizationId: ATELIER_NORD_ID,
          role: 'owner',
          scopes: ['tasks:read', 'tasks:write', 'members:read', 'webhooks:manage'],
          expiresAt: '2026-12-08T13:07:00Z',
        });
      }),
      http.all(`${IDENTITY_URL}/internal/v1/*`, async ({ request: call }) => {
        await record(call);
        return identityAnswer(call);
      }),
    );
    app = await createGatewayApplication(
      testConfig(
        {
          REDIS_URL: redis.getConnectionUrl(),
          IDENTITY_SERVICE_URL: IDENTITY_URL,
          FEDERATED_CONTINUATION_URL: SIGN_IN_CONTINUATION,
          FEDERATED_LINK_CONTINUATION_URL: LINK_CONTINUATION,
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
    identityAnswer = () => problem(500, 'unexpected');
  });

  afterAll(async () => {
    await app.close();
    network.close();
    await redis.stop();
  });

  const callsTo = (suffix: string): IdentityCall[] =>
    calls.filter((call) => call.path.endsWith(suffix));

  describe('rollout', () => {
    it.each([
      ['get', '/v1/auth/sign-in-providers', '/v1/auth/sign-in-providers', undefined, []],
      ['get', '/v1/me/sign-in-providers', '/v1/me/sign-in-providers', undefined, []],
      [
        'post',
        '/v1/me/sign-in-providers/linking',
        '/v1/me/sign-in-providers/linking',
        { provider: 'github' },
        [],
      ],
      [
        'post',
        '/v1/me/sign-in-providers/linking/finish',
        '/v1/me/sign-in-providers/linking/finish',
        {},
        [`__Host-cw_federated_receipt=${RECEIPT}`],
      ],
      [
        'delete',
        '/v1/me/sign-in-providers/{provider}',
        '/v1/me/sign-in-providers/github',
        undefined,
        [],
      ],
    ] as const)(
      '%s %s answers 503 upstream.unavailable with Retry-After while identity-service does not serve it',
      async (method, path, url, body, cookies) => {
        identityAnswer = () => problem(404, 'http.not-found');

        const response = await send(method, path, url, {
          ...(body === undefined ? {} : { body }),
          cookies,
        });

        expect(response.status).toBe(503);
        expect(response.body).toMatchObject({
          code: 'upstream.unavailable',
          details: { service: 'identity-service' },
        });
        expect(response.headers['retry-after']).toBe('30');
        expect(response.headers['set-cookie'] ?? []).not.toContainEqual(
          expect.stringMatching(/^__Host-cw_federated_flow=[^;]/u),
        );
        expect(calls.filter((call) => !call.path.endsWith('/tokens/introspect'))).toHaveLength(1);
      },
    );
  });

  it('lists the enabled providers for nobody, with no introspection', async () => {
    identityAnswer = () => HttpResponse.json({ providers: [{ provider: 'github' }] });

    const response = await request(server)
      .get('/v1/auth/sign-in-providers')
      .set('X-Forwarded-For', CLIENT_ADDRESS);
    expectPublicResponse('get', '/v1/auth/sign-in-providers', response);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ providers: [{ provider: 'github' }] });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      method: 'GET',
      path: '/internal/v1/auth/sign-in-providers',
      principal: { actor: { type: 'anonymous' }, organizationId: null },
    });
  });

  it('discovers and starts GitHub sign-up without a session', async () => {
    const discovery = '/v1/auth/sign-up/providers';
    const start = '/v1/auth/sign-up/federated/start';
    identityAnswer = (call) => {
      switch (new URL(call.url).pathname) {
        case `/internal${discovery}`:
          return HttpResponse.json({ providers: [{ provider: 'github' }] });
        case `/internal${start}`:
          return HttpResponse.json({
            authorizationUrl: AUTHORIZATION_URL,
            browserBinding: BINDING,
            expiresAt: new Date(Date.now() + 1_200_000).toISOString(),
          });
        default:
          return problem(500, 'unexpected');
      }
    };

    const providers = await send('get', discovery, discovery);
    expect(providers.body).toEqual({ providers: [{ provider: 'github' }] });
    expect(providers.headers['cache-control']).toBe('private, no-store');

    const body = { provider: 'github', acceptTerms: true, language: 'fr' };
    const started = await send('post', start, start, { body });
    expect(started.body).toEqual({ authorizationUrl: AUTHORIZATION_URL });
    expect(started.headers['cache-control']).toBe('private, no-store');
    expect(started.headers['set-cookie']).toEqual([
      `__Host-cw_federated_flow=${BINDING}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600`,
      '__Host-cw_federated_receipt=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0',
    ]);
    const principal = { actor: { type: 'anonymous' }, organizationId: null };
    expect(calls).toMatchObject([
      { method: 'GET', path: `/internal${discovery}`, principal },
      {
        method: 'POST',
        path: `/internal${start}`,
        body: { ...body, rememberMe: false },
        principal,
      },
    ]);
  });

  it('keeps malformed sign-up start responses private and uncacheable', async () => {
    const response = await request(server)
      .post('/v1/auth/sign-up/federated/start')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Content-Type', 'application/json')
      .send('{invalid');

    expect(response.status).toBe(400);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(calls).toHaveLength(0);
  });

  it('links GitHub from the start to the finish through the shared callback', async () => {
    identityAnswer = (call) => {
      const path = new URL(call.url).pathname;
      if (path.endsWith('/sign-in-providers/linking')) {
        return HttpResponse.json({
          authorizationUrl: AUTHORIZATION_URL,
          browserBinding: BINDING,
          expiresAt: new Date(Date.now() + 1_200_000).toISOString(),
        });
      }
      if (path.endsWith('/federated/oauth/callback')) {
        return HttpResponse.json({
          receipt: RECEIPT,
          intent: 'link',
          expiresAt: new Date(Date.now() + 240_000).toISOString(),
        });
      }
      if (path.endsWith('/sign-in-providers/linking/finish')) {
        return HttpResponse.json(LINK, { status: 201 });
      }
      return problem(500, 'unexpected');
    };

    const started = await send(
      'post',
      '/v1/me/sign-in-providers/linking',
      '/v1/me/sign-in-providers/linking',
      { body: { provider: 'github' } },
    );
    expect(started.status).toBe(200);
    expect(started.body).toEqual({ authorizationUrl: AUTHORIZATION_URL });
    expect(started.headers['cache-control']).toBe('private, no-store');
    expect(started.headers['set-cookie']).toEqual([
      `__Host-cw_federated_flow=${BINDING}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600`,
      '__Host-cw_federated_receipt=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0',
    ]);

    const callback = await request(server)
      .get('/v1/auth/sign-in/federated/providers/github/callback')
      .query({ state: STATE, code: CODE })
      .set('X-Forwarded-For', CLIENT_ADDRESS)
      .set('Cookie', `__Host-cw_federated_flow=${BINDING}`);
    expectPublicResponse(
      'get',
      '/v1/auth/sign-in/federated/providers/{provider}/callback',
      callback,
    );
    expect(callback.status).toBe(303);
    expect(callback.headers.location).toBe(LINK_CONTINUATION);
    expect(callback.headers['set-cookie']).toEqual([
      `__Host-cw_federated_receipt=${RECEIPT}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=120`,
      '__Host-cw_federated_flow=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0',
    ]);

    const finished = await send(
      'post',
      '/v1/me/sign-in-providers/linking/finish',
      '/v1/me/sign-in-providers/linking/finish',
      { body: {}, cookies: [`__Host-cw_federated_receipt=${RECEIPT}`] },
    );
    expect(finished.status).toBe(201);
    expect(finished.body).toEqual(LINK);
    expect(finished.headers.location).toBe('/v1/me/sign-in-providers/github');
    expect(finished.headers['set-cookie']).toEqual([
      '__Host-cw_federated_receipt=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0',
    ]);

    const account = { type: 'user', id: CAMILLE.id };
    expect(callsTo('/sign-in-providers/linking')[0]).toMatchObject({
      body: { sessionId: SESSION_ID, provider: 'github' },
      principal: { actor: account, organizationId: null, role: null },
    });
    expect(callsTo('/federated/oauth/callback')[0]).toMatchObject({
      body: {
        provider: 'github',
        state: STATE,
        browserBinding: BINDING,
        response: { outcome: 'authorized', code: CODE },
      },
      principal: { actor: { type: 'anonymous' }, organizationId: null },
    });
    expect(callsTo('/sign-in-providers/linking/finish')[0]).toMatchObject({
      path: `/internal/v1/users/${CAMILLE.id}/sign-in-providers/linking/finish`,
      body: {
        sessionId: SESSION_ID,
        receipt: RECEIPT,
        client: { ipAddress: CLIENT_ADDRESS },
      },
      principal: { actor: account, organizationId: null, role: null },
    });
    for (const call of callsTo('/tokens/introspect')) {
      expect(call.body).toEqual({ token: SESSION });
    }
  });

  it('sends the receipt of an older identity-service without intent to the sign-in continuation', async () => {
    identityAnswer = () =>
      HttpResponse.json({
        receipt: RECEIPT,
        expiresAt: new Date(Date.now() + 240_000).toISOString(),
      });

    const callback = await request(server)
      .get('/v1/auth/sign-in/federated/providers/github/callback')
      .query({ state: STATE, code: CODE })
      .set('X-Forwarded-For', CLIENT_ADDRESS)
      .set('Cookie', `__Host-cw_federated_flow=${BINDING}`);

    expectPublicResponse(
      'get',
      '/v1/auth/sign-in/federated/providers/{provider}/callback',
      callback,
    );
    expect(callback.status).toBe(303);
    expect(callback.headers.location).toBe(SIGN_IN_CONTINUATION);
    expect(callback.headers['set-cookie']).toContain(
      `__Host-cw_federated_receipt=${RECEIPT}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=120`,
    );
  });

  it.each([
    ['malformed JSON', '{"receipt":', 'request.invalid'],
    [
      'a body over the size limit',
      JSON.stringify({ padding: 'x'.repeat(1_100_000) }),
      'request.body-too-large',
    ],
  ])(
    'clears the receipt of a link finish whose body the parser refuses: %s',
    async (_label, body, code) => {
      const response = await request(server)
        .post('/v1/me/sign-in-providers/linking/finish')
        .set('X-Forwarded-For', CLIENT_ADDRESS)
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', `__Host-cw_session=${SESSION}; __Host-cw_federated_receipt=${RECEIPT}`)
        .set('Content-Type', 'application/json')
        .send(body);
      expectPublicResponse('post', '/v1/me/sign-in-providers/linking/finish', response);

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code });
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(response.headers['set-cookie']).toEqual([
        '__Host-cw_federated_receipt=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0',
      ]);
      expect(response.text).not.toContain(RECEIPT);
      expect(callsTo('/sign-in-providers/linking/finish')).toHaveLength(0);
    },
  );

  it('relays a refused link and a refused removal with the titles of the contract', async () => {
    identityAnswer = (call) =>
      new URL(call.url).pathname.endsWith('/unlink')
        ? problem(409, 'auth.last-sign-in-method', { provider: 'github' })
        : problem(422, 'auth.provider-link-cancelled', { provider: 'github' });

    const finished = await send(
      'post',
      '/v1/me/sign-in-providers/linking/finish',
      '/v1/me/sign-in-providers/linking/finish',
      { body: {}, cookies: [`__Host-cw_federated_receipt=${RECEIPT}`] },
    );
    const removed = await send(
      'delete',
      '/v1/me/sign-in-providers/{provider}',
      '/v1/me/sign-in-providers/github',
    );

    expect(finished.status).toBe(422);
    expect(finished.body).toMatchObject({
      title: 'L’association a été annulée.',
      code: 'auth.provider-link-cancelled',
      details: { provider: 'github' },
    });
    expect(finished.headers['set-cookie']).toEqual([
      '__Host-cw_federated_receipt=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0',
    ]);
    expect(removed.status).toBe(409);
    expect(removed.body).toMatchObject({
      title: 'Gardez au moins une méthode : mot de passe ou fournisseur associé.',
      code: 'auth.last-sign-in-method',
      details: { provider: 'github' },
    });
  });
});
