import { Writable } from 'node:stream';

import type { NestExpressApplication } from '@nestjs/platform-express';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import { http, HttpResponse, type JsonBodyType } from 'msw';
import { setupServer, type SetupServer } from 'msw/node';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { createGatewayApplication } from '../src/gateway-application.js';
import { ATELIER_NORD_ID, CAMILLE } from './support/fake-identity.js';
import { expectPublicResponse, responseExample } from './support/public-contract.js';
import { redisImage } from './support/redis-image.js';
import {
  ALLOWED_ORIGIN,
  generateSigningKeys,
  testConfig,
  type SigningKeys,
} from './support/test-environment.js';

/** Base URL of the faked identity-service. */
const IDENTITY_URL = 'http://identity-service.test';

/** Base URL of the faked task-service. */
const TASK_URL = 'http://task-service.test';

/** Session cookie of Camille in Atelier Nord, unique to this file. */
const SESSION = 'session-of-camille-in-atelier-nord-content-language';

/** Tags the routes must relay byte for byte, the mixed-case one included. */
const LANGUAGES: readonly string[] = ['en', 'fr', 'FR-ca'];

/** A public sign-up without a language. */
const SIGN_UP = {
  name: CAMILLE.name,
  email: CAMILLE.email,
  password: 'atelier-nord-sprint-14',
  acceptTerms: true,
} as const;

/** A public finish of the first-launch wizard without a language. */
const FINISH = { name: 'Produit', prefix: 'CAD', preset: 'blank' } as const;

/** A public space creation without a language, every member with a default given. */
const SPACE_CREATION = {
  name: 'Ressources humaines',
  prefix: 'RH',
  description: null,
  icon: 'users',
  color: 'lagon',
  visibility: 'organization',
} as const;

/** A call an upstream received: its route and its JSON body. */
interface UpstreamCall {
  // #region Properties
  /** Method and path of the call. */
  readonly route: string;

  /** The JSON body of the call. */
  readonly body: unknown;
  // #endregion
}

describe('the language of sign-up, onboarding and space creation over HTTP', () => {
  const network: SetupServer = setupServer();
  const calls: UpstreamCall[] = [];
  let keys: SigningKeys;
  let redis: StartedRedisContainer;
  let app: NestExpressApplication;
  let server: App;

  /**
   * Answers one route of an upstream, recording the body it received.
   *
   * @param url - Absolute URL of the route.
   * @param reply - The answer.
   */
  function upstream(url: string, reply: () => Response): void {
    network.use(
      http.post(url, async ({ request: call }) => {
        calls.push({
          route: `${call.method} ${new URL(call.url).pathname}`,
          body: JSON.parse(await call.text()) as unknown,
        });
        return reply();
      }),
    );
  }

  /**
   * Expects the one call the upstreams received and returns its body.
   *
   * @param route - Method and path of the expected call.
   * @returns The body sent.
   */
  function onlyBody(route: string): unknown {
    expect(calls.map((call: UpstreamCall) => call.route)).toEqual([route]);
    return calls[0]?.body;
  }

  /**
   * Sends a public `POST` and checks the answer against the public contract.
   *
   * @param path - Path of the operation.
   * @param body - JSON body.
   * @param headers - Further headers.
   * @returns The answer.
   */
  async function post(
    path: string,
    body: object,
    headers: Readonly<Record<string, string>> = {},
  ): Promise<request.Response> {
    const response: request.Response = await request(server)
      .post(path)
      .set({ Origin: ALLOWED_ORIGIN, ...headers })
      .send(body);
    expectPublicResponse('post', path, response);
    return response;
  }

  beforeAll(async () => {
    keys = generateSigningKeys();
    redis = await new RedisContainer(redisImage()).start();
    // Listening before the application exists: its internal HTTP clients take the `fetch` msw
    // intercepts when they are built. Requests to the gateway itself pass through unhandled.
    network.listen({ onUnhandledFrame: 'bypass' });
    app = await createGatewayApplication(
      testConfig(
        {
          REDIS_URL: redis.getConnectionUrl(),
          IDENTITY_SERVICE_URL: IDENTITY_URL,
          TASK_SERVICE_URL: TASK_URL,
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

  afterEach(() => {
    network.resetHandlers();
    calls.length = 0;
  });

  afterAll(async () => {
    await app.close();
    network.close();
    await redis.stop();
  });

  describe('POST /v1/auth/sign-up', () => {
    /** Answers the sign-up of identity-service. */
    function identitySignUp(): void {
      upstream(`${IDENTITY_URL}/internal/v1/auth/sign-up`, () =>
        HttpResponse.json(responseExample('post', '/v1/auth/sign-up', 202) as JsonBodyType, {
          status: 202,
        }),
      );
    }

    it('sends identity-service no language when the request has none', async () => {
      identitySignUp();

      const response: request.Response = await post('/v1/auth/sign-up', SIGN_UP);

      expect(response.status).toBe(202);
      expect(onlyBody('POST /internal/v1/auth/sign-up')).toEqual(SIGN_UP);
    });

    it.each(LANGUAGES)(
      'sends identity-service the language %s exactly as sent',
      async (language: string) => {
        identitySignUp();

        const response: request.Response = await post('/v1/auth/sign-up', {
          ...SIGN_UP,
          language,
        });

        expect(response.status).toBe(202);
        expect(onlyBody('POST /internal/v1/auth/sign-up')).toEqual({ ...SIGN_UP, language });
      },
    );
  });

  describe('routes of the session of Camille', () => {
    /** Answers the introspection of the session of Camille. */
    function introspection(): void {
      network.use(
        http.post(`${IDENTITY_URL}/internal/v1/tokens/introspect`, () =>
          HttpResponse.json({
            active: true,
            tokenType: 'session',
            sessionId: '019a6a2e-4b1c-7d3e-8f5a-2c9b7e1d4a62',
            userId: CAMILLE.id,
            organizationId: ATELIER_NORD_ID,
            role: 'owner',
            scopes: ['tasks:read', 'tasks:write'],
            expiresAt: '2026-12-08T13:07:00Z',
          }),
        ),
      );
    }

    /**
     * Sends a public `POST` with the session of Camille.
     *
     * @param path - Path of the operation.
     * @param body - JSON body.
     * @param headers - Further headers.
     * @returns The answer.
     */
    function postAsCamille(
      path: string,
      body: object,
      headers: Readonly<Record<string, string>> = {},
    ): Promise<request.Response> {
      return post(path, body, { Cookie: `__Host-cw_session=${SESSION}`, ...headers });
    }

    describe('POST /v1/me/onboarding/finish', () => {
      const FINISH_ROUTE = `/internal/v1/users/${CAMILLE.id}/onboarding/finish`;

      /** Answers the finish of task-service with the location and version it requires. */
      function taskFinish(): void {
        introspection();
        const state = responseExample('post', '/v1/me/onboarding/finish', 201) as {
          version: number;
          provisioning: { spaceId: string };
        };
        upstream(`${TASK_URL}${FINISH_ROUTE}`, () =>
          HttpResponse.json(state, {
            status: 201,
            headers: {
              ETag: `"${String(state.version)}"`,
              Location: `/internal/v1/spaces/${state.provisioning.spaceId}`,
            },
          }),
        );
      }

      it('sends task-service no language when the request has none', async () => {
        taskFinish();

        const response: request.Response = await postAsCamille('/v1/me/onboarding/finish', FINISH);

        expect(response.status).toBe(201);
        expect(onlyBody(`POST ${FINISH_ROUTE}`)).toEqual(FINISH);
      });

      it.each(LANGUAGES)(
        'sends task-service the language %s exactly as sent',
        async (language: string) => {
          taskFinish();

          const response: request.Response = await postAsCamille('/v1/me/onboarding/finish', {
            ...FINISH,
            language,
          });

          expect(response.status).toBe(201);
          expect(onlyBody(`POST ${FINISH_ROUTE}`)).toEqual({ ...FINISH, language });
        },
      );
    });

    describe('POST /v1/spaces', () => {
      /** Answers the space creation of task-service. */
      function taskCreateSpace(): void {
        introspection();
        upstream(`${TASK_URL}/internal/v1/spaces`, () =>
          HttpResponse.json(responseExample('post', '/v1/spaces', 201) as JsonBodyType, {
            status: 201,
          }),
        );
      }

      it('sends task-service no language when the request has none', async () => {
        taskCreateSpace();

        const response: request.Response = await postAsCamille('/v1/spaces', SPACE_CREATION);

        expect(response.status).toBe(201);
        expect(onlyBody('POST /internal/v1/spaces')).toEqual(SPACE_CREATION);
      });

      it('relays a newly supported icon through space creation', async () => {
        introspection();
        const example = responseExample('post', '/v1/spaces', 201) as {
          space: { icon: string };
        };
        const created = { ...example, space: { ...example.space, icon: 'buildings' } };
        upstream(`${TASK_URL}/internal/v1/spaces`, () =>
          HttpResponse.json(created as JsonBodyType, { status: 201 }),
        );

        const creation = { ...SPACE_CREATION, icon: 'buildings' };
        const response: request.Response = await postAsCamille('/v1/spaces', creation);

        expect(response.status).toBe(201);
        expect(onlyBody('POST /internal/v1/spaces')).toEqual(creation);
        expect(response.body).toEqual(created);
      });

      it.each(LANGUAGES)(
        'sends task-service the language %s exactly as sent',
        async (language: string) => {
          taskCreateSpace();

          const response: request.Response = await postAsCamille('/v1/spaces', {
            ...SPACE_CREATION,
            language,
          });

          expect(response.status).toBe(201);
          expect(onlyBody('POST /internal/v1/spaces')).toEqual({ ...SPACE_CREATION, language });
        },
      );
    });
  });
});
