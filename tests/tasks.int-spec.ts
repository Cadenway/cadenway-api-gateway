import { Writable } from 'node:stream';

import { InternalTokenVerifier, type InternalPrincipal } from '@cadenway/nest-common';
import { QueryGetListWorkloadInternalResponse } from '@cadenway/contracts/validators/internal/task-service';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import { delay, http, HttpHandler, HttpResponse, type JsonBodyType } from 'msw';
import { setupServer, type SetupServer } from 'msw/node';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { createGatewayApplication } from '../src/gateway-application.js';
import { ATELIER_NORD_ID, CAMILLE } from './support/fake-identity.js';
import { taskDetailCore } from './support/fake-task.js';
import {
  expectPublicResponse,
  responseExample,
  type SpecMethod,
} from './support/public-contract.js';
import { redisImage } from './support/redis-image.js';
import {
  ALLOWED_ORIGIN,
  GATEWAY_ISSUER,
  generateSigningKeys,
  testConfig,
  type SigningKeys,
} from './support/test-environment.js';

/**
 * Base URL of the faked identity-service.
 */
const IDENTITY_URL = 'http://identity-service.test';

/**
 * Base URL of the faked task-service.
 */
const TASK_URL = 'http://task-service.test';
const ORGANIZATION_URL = 'http://organization-service.test';

/** Base URL of the faked storage-service. */
const STORAGE_URL = 'http://storage-service.test';

/** Base URL of the faked integration-service. */
const INTEGRATION_URL = 'http://integration-service.test';

/** The Git links of CAD-483, from the example page of the contract. */
const GIT_LINKS_PAGE = {
  items: (
    responseExample('get', '/v1/tasks/{taskKey}/git-links', 200) as {
      readonly items: readonly Record<string, JsonBodyType>[];
    }
  ).items.map((link) => ({ ...link, taskKey: 'CAD-483' })),
  nextCursor: null,
};

/**
 * Session cookie of Camille in Atelier Nord.
 */
const SESSION = 'session-of-camille-in-atelier-nord';

/**
 * Personal API token of Camille holding `tasks:read` only.
 */
const READ_TOKEN = 'cw_pat_TasksReadTokenOfCamille0000000000000';

/**
 * Id of the list "Sprint 14" of the contract examples.
 */
const LIST_ID = '019a7001-2b3c-7d4e-8f5a-6b7c8d9e0f12';

/** First comments page returned for the task detail fixture. */
const COMMENTS_PAGE = {
  items: [
    {
      ...(responseExample('post', '/v1/tasks/{taskKey}/comments', 201) as Record<
        string,
        JsonBodyType
      >),
      taskKey: 'CAD-483',
    },
  ],
  nextCursor: null,
  total: 1,
};

/**
 * A call task-service received.
 */
interface TaskCall {
  // #region Properties
  /** Method and path with its query, decoded. */
  readonly route: string;

  /** Headers of the call. */
  readonly headers: Headers;

  /** The verified internal token. */
  readonly principal: InternalPrincipal;
  // #endregion
}

describe('the task core routes against task-service over HTTP', () => {
  const logLines: string[] = [];
  const network: SetupServer = setupServer();
  const taskCalls: TaskCall[] = [];
  let keys: SigningKeys;
  let verifier: InternalTokenVerifier;
  let integrationVerifier: InternalTokenVerifier;
  const integrationCalls: TaskCall[] = [];
  let redis: StartedRedisContainer;
  let app: NestExpressApplication;
  let server: App;

  /**
   * Answers one call of task-service, recording it.
   *
   * @param method - Method to answer.
   * @param path - Path to answer, from `/internal`.
   * @param reply - The answer.
   */
  function taskService(
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    reply: () => Response,
  ): void {
    network.use(
      http[method](`${TASK_URL}${path}`, async ({ request: call }) => {
        const url: URL = new URL(call.url);
        taskCalls.push({
          route: `${call.method} ${decodeURIComponent(`${url.pathname}${url.search}`)}`,
          headers: call.headers,
          principal: await verifier.verify(
            (call.headers.get('Authorization') ?? '').replace(/^Bearer /u, ''),
          ),
        });
        return reply();
      }),
    );
  }

  /**
   * Sends a public request with the session of Camille and checks it against the public contract.
   *
   * @param method - Method of the operation.
   * @param path - Path of the operation, as the spec writes it.
   * @param url - URL of the request.
   * @param options - Body and headers.
   * @param options.body - JSON body.
   * @param options.headers - Further headers.
   * @param options.bearer - A personal API token instead of the session cookie.
   * @returns The answer.
   */
  async function send(
    method: SpecMethod,
    path: string,
    url: string,
    options: { body?: object; headers?: Record<string, string>; bearer?: string } = {},
  ): Promise<request.Response> {
    let pending: request.Test = request(server)[method](url) as request.Test;
    pending =
      options.bearer === undefined
        ? pending.set('Cookie', `__Host-cw_session=${SESSION}`)
        : pending.set('Authorization', `Bearer ${options.bearer}`);
    if (method !== 'get') {
      pending = pending.set('Origin', ALLOWED_ORIGIN);
    }
    for (const [name, value] of Object.entries(options.headers ?? {})) {
      pending = pending.set(name, value);
    }
    const response: request.Response =
      options.body === undefined ? await pending : await pending.send(options.body);
    expectPublicResponse(method, path, response);
    return response;
  }

  beforeAll(async () => {
    keys = generateSigningKeys();
    verifier = await InternalTokenVerifier.create({
      audience: 'task-service',
      trustedIssuers: { [GATEWAY_ISSUER]: [keys.publicJwk] },
    });
    integrationVerifier = await InternalTokenVerifier.create({
      audience: 'integration-service',
      trustedIssuers: { [GATEWAY_ISSUER]: [keys.publicJwk] },
    });
    redis = await new RedisContainer(redisImage()).start();
    // Listening before the application exists: its internal HTTP clients take the `fetch` msw
    // intercepts when they are built. The Docker calls of Testcontainers are done by then, and the
    // requests to the gateway itself pass through unhandled.
    network.listen({ onUnhandledFrame: 'bypass' });
    network.use(
      http.post(`${IDENTITY_URL}/internal/v1/tokens/introspect`, () =>
        HttpResponse.json({
          active: true,
          tokenType: 'session',
          sessionId: '019a6a2e-4b1c-7d3e-8f5a-2c9b7e1d4a61',
          userId: CAMILLE.id,
          organizationId: ATELIER_NORD_ID,
          role: 'owner',
          scopes: ['tasks:read', 'tasks:write', 'members:read', 'webhooks:manage'],
          expiresAt: '2026-12-08T13:07:00Z',
        }),
      ),
      http.post(`${IDENTITY_URL}/internal/v1/api-tokens/introspect`, () =>
        HttpResponse.json({
          active: true,
          tokenType: 'api-token',
          apiTokenId: '019a6c30-7a8b-7c9d-8e0f-1a2b3c4d5e91',
          userId: CAMILLE.id,
          organizationId: ATELIER_NORD_ID,
          role: 'owner',
          scopes: ['tasks:read'],
          expiresAt: null,
        }),
      ),
    );
    const sink: Writable = new Writable({
      write(chunk: Buffer, _encoding: BufferEncoding, done: () => void): void {
        logLines.push(...chunk.toString('utf8').split('\n').filter(Boolean));
        done();
      },
    });
    app = await createGatewayApplication(
      testConfig(
        {
          REDIS_URL: redis.getConnectionUrl(),
          IDENTITY_SERVICE_URL: IDENTITY_URL,
          TASK_SERVICE_URL: TASK_URL,
          ORGANIZATION_SERVICE_URL: ORGANIZATION_URL,
          STORAGE_SERVICE_URL: STORAGE_URL,
          INTEGRATION_SERVICE_URL: INTEGRATION_URL,
        },
        keys,
      ),
      sink,
    );
    await app.init();
    server = app.getHttpServer();
    integrationService(gitLinksAnswer, false);
  });

  afterEach(() => {
    taskCalls.length = 0;
    integrationCalls.length = 0;
    integrationService(gitLinksAnswer, false);
  });

  /**
   * Answers the Git link read of integration-service, recording it. Without `once`, it becomes
   * the answer of every later read.
   *
   * @param reply - The answer.
   * @param once - Whether it answers the next read only.
   */
  function integrationService(reply: () => Response | Promise<Response>, once = true): void {
    network.use(
      http.get(
        `${INTEGRATION_URL}/internal/v1/tasks/:taskKey/git-links`,
        async ({ request: call }) => {
          const url: URL = new URL(call.url);
          integrationCalls.push({
            route: `${call.method} ${decodeURIComponent(`${url.pathname}${url.search}`)}`,
            headers: call.headers,
            principal: await integrationVerifier.verify(
              (call.headers.get('Authorization') ?? '').replace(/^Bearer /u, ''),
            ),
          });
          return reply();
        },
        { once },
      ),
    );
  }

  /**
   * The Git links page as integration-service answers it, with its private cache policy.
   *
   * @returns The answer.
   */
  function gitLinksAnswer(): Response {
    return HttpResponse.json(GIT_LINKS_PAGE, { headers: { 'Cache-Control': 'private, no-store' } });
  }

  afterAll(async () => {
    await app.close();
    network.close();
    await redis.stop();
  });

  it.each([
    { suffix: 'tasks', body: {} },
    { suffix: 'task-groups', body: { groupBy: 'status' } },
    { suffix: 'workload', body: { weekStart: '2026-11-02' } },
    { suffix: 'activity', body: {} },
  ])('forwards QUERY $suffix as JSON to task-service', async ({ suffix, body }) => {
    const path = `/v1/lists/{listId}/${suffix}`;
    if (suffix === 'workload') {
      QueryGetListWorkloadInternalResponse.parse(responseExample('get', path, 200));
    }
    const received: unknown[] = [];
    network.use(
      new HttpHandler(
        'QUERY',
        `${TASK_URL}/internal/v1/lists/${LIST_ID}/${suffix}`,
        async ({ request: call }) => {
          received.push({
            method: call.method,
            contentType: call.headers.get('content-type'),
            body: (await call.json()) as unknown,
            principal: await verifier.verify(
              (call.headers.get('Authorization') ?? '').replace(/^Bearer /u, ''),
            ),
          });
          return HttpResponse.json(responseExample('get', path, 200) as JsonBodyType);
        },
      ),
    );
    const response = await send('query', path, `/v1/lists/${LIST_ID}/${suffix}`, { body });
    expect(received).toHaveLength(1);
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(received[0]).toMatchObject({
      method: 'QUERY',
      contentType: 'application/json',
      body,
      principal: { organizationId: ATELIER_NORD_ID },
    });
  });

  it('forwards the member QUERY to organization-service, then looks up the status messages of its accounts at identity-service', async () => {
    const received: unknown[] = [];
    const lookups: unknown[] = [];
    const organizationVerifier = await InternalTokenVerifier.create({
      audience: 'organization-service',
      trustedIssuers: { [GATEWAY_ISSUER]: [keys.publicJwk] },
    });
    const identityVerifier = await InternalTokenVerifier.create({
      audience: 'identity-service',
      trustedIssuers: { [GATEWAY_ISSUER]: [keys.publicJwk] },
    });
    const page = responseExample('get', '/v1/members', 200) as {
      readonly items: readonly { readonly userId: string }[];
    };
    network.use(
      http.post(`${IDENTITY_URL}/internal/v1/status-messages/lookup`, async ({ request: call }) => {
        lookups.push({
          body: (await call.json()) as unknown,
          principal: await identityVerifier.verify(
            (call.headers.get('Authorization') ?? '').replace(/^Bearer /u, ''),
          ),
        });
        return HttpResponse.json(
          {
            items: [
              {
                userId: page.items[0]?.userId,
                statusMessage: {
                  icon: 'users',
                  text: 'En réunion',
                  clearAfter: '1-hour',
                  clearsAt: '2026-11-24T10:00:00Z',
                },
                version: 4,
              },
            ],
          },
          { headers: { 'Cache-Control': 'no-store' } },
        );
      }),
    );
    network.use(
      new HttpHandler(
        'QUERY',
        `${ORGANIZATION_URL}/internal/v1/members`,
        async ({ request: call }) => {
          received.push({
            method: call.method,
            body: (await call.json()) as unknown,
            principal: await organizationVerifier.verify(
              (call.headers.get('Authorization') ?? '').replace(/^Bearer /u, ''),
            ),
          });
          return HttpResponse.json(responseExample('get', '/v1/members', 200) as JsonBodyType);
        },
      ),
    );
    const response = await send('query', '/v1/members', '/v1/members', { body: {} });
    expect(response.status).toBe(200);
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      method: 'QUERY',
      body: { limit: 50 },
      principal: { organizationId: ATELIER_NORD_ID },
    });
    expect(lookups).toEqual([
      {
        body: { userIds: page.items.map((member) => member.userId) },
        principal: expect.objectContaining({
          issuer: GATEWAY_ISSUER,
          actor: { type: 'user', id: CAMILLE.id },
          organizationId: ATELIER_NORD_ID,
        }) as unknown,
      },
    ]);
    expect(response.headers['cache-control']).toBe('private, no-store');
    const items = (response.body as { items: Record<string, unknown>[] }).items;
    expect(items[0]).toMatchObject({
      statusMessageVersion: 4,
      statusMessage: { text: 'En réunion' },
    });
    expect(items[1]).not.toHaveProperty('statusMessage');
  });

  it('downloads CSV from a QUERY NDJSON stream', async () => {
    const received: unknown[] = [];
    network.use(
      new HttpHandler(
        'QUERY',
        `${TASK_URL}/internal/v1/lists/${LIST_ID}/tasks/export`,
        async ({ request: call }) => {
          received.push({
            method: call.method,
            accept: call.headers.get('accept'),
            body: (await call.json()) as unknown,
          });
          return new HttpResponse(
            `${JSON.stringify({ kind: 'metadata', filename: 'sprint-14.csv', header: '"Nom"' })}\n${JSON.stringify({ kind: 'complete', rowCount: 0 })}\n`,
            { headers: { 'Content-Type': 'application/x-ndjson' } },
          );
        },
      ),
    );
    const response = await send(
      'query',
      '/v1/lists/{listId}/tasks/export',
      `/v1/lists/${LIST_ID}/tasks/export`,
      { body: {} },
    );
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.text).toBe('"Nom"\r\n');
    expect(received).toEqual([
      expect.objectContaining({ method: 'QUERY', accept: 'application/x-ndjson' }),
    ]);
  });

  it('keeps the session cookie usable when Identity temporarily cannot verify membership', async () => {
    let proofUnavailable = true;
    network.use(
      http.post(`${IDENTITY_URL}/internal/v1/tokens/introspect`, () => {
        if (!proofUnavailable) {
          return;
        }
        return HttpResponse.json(
          {
            type: 'about:blank',
            title: 'Service Unavailable',
            status: 503,
            code: 'organization.unavailable',
          },
          { status: 503, headers: { 'Content-Type': 'application/problem+json' } },
        );
      }),
    );

    try {
      const unavailable = await send('get', '/v1/tasks/{taskKey}', '/v1/tasks/CAD-482', {
        headers: { 'If-Organization-Match': ATELIER_NORD_ID },
      });
      expect(unavailable.status).toBe(503);
      expect(unavailable.body).toMatchObject({
        code: 'upstream.unavailable',
        details: { service: 'identity-service' },
      });
      expect(unavailable.headers['set-cookie']).toBeUndefined();
      expect(unavailable.headers['cache-control']).toBe('private, no-store');
      expect(taskCalls).toHaveLength(0);
    } finally {
      proofUnavailable = false;
    }

    taskService('get', '/internal/v1/tasks/CAD-482', () =>
      HttpResponse.json(responseExample('get', '/v1/tasks/{taskKey}', 200) as JsonBodyType),
    );
    const recovered = await send('get', '/v1/tasks/{taskKey}', '/v1/tasks/CAD-482', {
      headers: { 'If-Organization-Match': ATELIER_NORD_ID },
    });
    expect(recovered.status).toBe(200);
    expect(taskCalls.map((call) => call.principal.organizationId)).toEqual([ATELIER_NORD_ID]);
  });

  it('reads a nullable attachment author through authenticated Storage list and detail calls', async () => {
    const taskKey = 'CAD-482';
    const id = '019a7004-3b2c-7d4e-8f5a-6b7c8d9e0f15';
    const path = `/internal/v1/tasks/${taskKey}/attachments`;
    const attachment = {
      id,
      taskKey,
      fileName: 'capture.png',
      contentType: 'image/png',
      sizeBytes: 100,
      authorUserId: null,
      uploadedAt: '2026-11-20T10:00:00Z',
      version: 3,
    };
    const storageVerifier = await InternalTokenVerifier.create({
      audience: 'storage-service',
      trustedIssuers: { [GATEWAY_ISSUER]: [keys.publicJwk] },
    });
    const callers: InternalPrincipal[] = [];
    taskService(
      'get',
      `/internal/v1/tasks/${taskKey}/attachment-access`,
      () => new HttpResponse(null, { status: 204, headers: { 'Cache-Control': 'no-store' } }),
    );
    network.use(
      http.get(`${STORAGE_URL}${path}/:attachmentId?`, async ({ request: call, params }) => {
        callers.push(
          await storageVerifier.verify(
            (call.headers.get('Authorization') ?? '').replace(/^Bearer /u, ''),
          ),
        );
        return params.attachmentId === undefined
          ? HttpResponse.json({ items: [attachment], nextCursor: null })
          : HttpResponse.json(attachment, { headers: { ETag: '"3"' } });
      }),
    );

    const list = await send(
      'get',
      '/v1/tasks/{taskKey}/attachments',
      `/v1/tasks/${taskKey}/attachments`,
    );
    const detail = await send(
      'get',
      '/v1/tasks/{taskKey}/attachments/{attachmentId}',
      `/v1/tasks/${taskKey}/attachments/${id}`,
    );
    expect(list.status).toBe(200);
    expect(list.body).toEqual({ items: [attachment], nextCursor: null });
    expect(detail.status).toBe(200);
    expect(detail.headers.etag).toBe('"3"');
    expect(detail.body).toEqual(attachment);
    expect(taskCalls.map((call) => call.route)).toEqual([
      `GET /internal/v1/tasks/${taskKey}/attachment-access?mode=read`,
      `GET /internal/v1/tasks/${taskKey}/attachment-access?mode=read`,
    ]);
    expect(callers).toHaveLength(2);
    for (const caller of callers) {
      expect(caller).toMatchObject({
        actor: { type: 'user', id: CAMILLE.id },
        organizationId: ATELIER_NORD_ID,
      });
    }
  });

  it('creates a task with its Idempotency-Key relayed, answering its Location and ETag', async () => {
    const created: unknown = responseExample('post', '/v1/lists/{listId}/tasks', 201);
    taskService('post', `/internal/v1/lists/${LIST_ID}/tasks`, () =>
      HttpResponse.json(created as JsonBodyType, {
        status: 201,
        headers: { Location: '/internal/v1/tasks/CAD-732', ETag: '"1"' },
      }),
    );

    const response: request.Response = await send(
      'post',
      '/v1/lists/{listId}/tasks',
      `/v1/lists/${LIST_ID}/tasks`,
      {
        body: { name: 'Ajouter la connexion par lien magique', labels: ['Auth'] },
        headers: { 'Idempotency-Key': '5d0c6f1e-2a3b-4c5d-8e9f-0a1b2c3d4e5f' },
      },
    );

    expect(response.status, JSON.stringify(response.body)).toBe(201);
    expect(response.headers.location).toBe('/v1/tasks/CAD-732');
    expect(response.headers.etag).toBe('"1"');
    expect(taskCalls).toHaveLength(1);
    expect(taskCalls[0]?.headers.get('Idempotency-Key')).toBe(
      '5d0c6f1e-2a3b-4c5d-8e9f-0a1b2c3d4e5f',
    );
    expect(taskCalls[0]?.principal).toMatchObject({
      issuer: GATEWAY_ISSUER,
      actor: { type: 'user', id: CAMILLE.id },
      organizationId: ATELIER_NORD_ID,
    });
  });

  it('composes the detail of a task with partial empty and the ETag of the task', async () => {
    taskService('get', '/internal/v1/tasks/CAD-483/detail', () =>
      HttpResponse.json(taskDetailCore() as JsonBodyType),
    );
    taskService('get', '/internal/v1/tasks/CAD-483/comments', () =>
      HttpResponse.json(COMMENTS_PAGE),
    );

    const response: request.Response = await send(
      'get',
      '/v1/tasks/{taskKey}/detail',
      '/v1/tasks/CAD-483/detail',
    );

    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.body).toEqual({
      ...taskDetailCore(),
      comments: COMMENTS_PAGE,
      development: GIT_LINKS_PAGE,
      partial: [],
    });
    expect(response.headers.etag).toBe(`"${String(taskDetailCore().task.version)}"`);
  });

  it('fails the whole detail when the comments read denies visibility', async () => {
    taskService('get', '/internal/v1/tasks/CAD-483/detail', () =>
      HttpResponse.json(taskDetailCore() as JsonBodyType),
    );
    taskService('get', '/internal/v1/tasks/CAD-483/comments', () =>
      HttpResponse.json(
        { type: 'about:blank', title: 'Not Found', status: 404, code: 'task.not-found' },
        { status: 404, headers: { 'Content-Type': 'application/problem+json' } },
      ),
    );

    const response = await send('get', '/v1/tasks/{taskKey}/detail', '/v1/tasks/CAD-483/detail');

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: 'task.not-found' });
    expect(response.body).not.toHaveProperty('partial');
    expect(taskCalls.map((call: TaskCall) => call.route)).toEqual(
      expect.arrayContaining([
        'GET /internal/v1/tasks/CAD-483/detail',
        'GET /internal/v1/tasks/CAD-483/comments?limit=50',
      ]),
    );
  });

  it.each([
    [403, 'auth.issuer-not-allowed'],
    [404, 'comment.not-found'],
  ])('returns partial comments for an internal %i %s', async (status, code) => {
    taskService('get', '/internal/v1/tasks/CAD-483/detail', () =>
      HttpResponse.json(taskDetailCore() as JsonBodyType),
    );
    taskService('get', '/internal/v1/tasks/CAD-483/comments', () =>
      HttpResponse.json(
        { type: 'about:blank', title: 'Internal', status, code },
        { status, headers: { 'Content-Type': 'application/problem+json' } },
      ),
    );
    const response = await send('get', '/v1/tasks/{taskKey}/detail', '/v1/tasks/CAD-483/detail');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      ...taskDetailCore(),
      development: GIT_LINKS_PAGE,
      partial: ['comments'],
    });
  });

  it('answers the slow core problem when comments deny visibility first', async () => {
    network.use(
      http.get(`${TASK_URL}/internal/v1/tasks/CAD-483/detail`, async () => {
        await delay(100);
        return HttpResponse.json(
          { type: 'about:blank', title: 'Internal', status: 404, code: 'task.trashed' },
          { status: 404, headers: { 'Content-Type': 'application/problem+json' } },
        );
      }),
    );
    taskService('get', '/internal/v1/tasks/CAD-483/comments', () =>
      HttpResponse.json(
        { type: 'about:blank', title: 'Internal', status: 404, code: 'task.not-found' },
        { status: 404, headers: { 'Content-Type': 'application/problem+json' } },
      ),
    );
    const response = await send('get', '/v1/tasks/{taskKey}/detail', '/v1/tasks/CAD-483/detail');
    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: 'task.trashed' });
  });

  it('returns the authorized core with partial comments after the part deadline', async () => {
    taskService('get', '/internal/v1/tasks/CAD-483/detail', () =>
      HttpResponse.json(taskDetailCore() as JsonBodyType),
    );
    network.use(
      http.get(`${TASK_URL}/internal/v1/tasks/CAD-483/comments`, async () => {
        await delay(1200);
        return HttpResponse.json(COMMENTS_PAGE);
      }),
    );
    const response = await send('get', '/v1/tasks/{taskKey}/detail', '/v1/tasks/CAD-483/detail');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      ...taskDetailCore(),
      development: GIT_LINKS_PAGE,
      partial: ['comments'],
    });
    await delay(500);
  });

  it('reads the Git links of the detail after the core, for the user and organization of the session', async () => {
    let coreAnswered = false;
    network.use(
      http.get(`${TASK_URL}/internal/v1/tasks/CAD-483/detail`, async () => {
        await delay(50);
        coreAnswered = true;
        return HttpResponse.json(taskDetailCore() as JsonBodyType);
      }),
    );
    taskService('get', '/internal/v1/tasks/CAD-483/comments', () =>
      HttpResponse.json(COMMENTS_PAGE),
    );
    let readAfterCore = false;
    integrationService(() => {
      readAfterCore = coreAnswered;
      return gitLinksAnswer();
    });

    const response = await send('get', '/v1/tasks/{taskKey}/detail', '/v1/tasks/CAD-483/detail');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ development: GIT_LINKS_PAGE, partial: [] });
    expect(readAfterCore).toBe(true);
    expect(integrationCalls.map((call: TaskCall) => call.route)).toEqual([
      'GET /internal/v1/tasks/CAD-483/git-links?limit=50',
    ]);
    expect(integrationCalls[0]?.principal).toMatchObject({
      issuer: GATEWAY_ISSUER,
      actor: { type: 'user', id: CAMILLE.id },
      organizationId: ATELIER_NORD_ID,
    });
  });

  it.each([
    [
      'an unavailable integration-service',
      () =>
        HttpResponse.json(
          {
            type: 'about:blank',
            title: 'Unavailable',
            status: 503,
            code: 'integration.unavailable',
          },
          { status: 503, headers: { 'Content-Type': 'application/problem+json' } },
        ),
    ],
    [
      'a refused internal token',
      () =>
        HttpResponse.json(
          { type: 'about:blank', title: 'Refused', status: 403, code: 'auth.issuer-not-allowed' },
          { status: 403, headers: { 'Content-Type': 'application/problem+json' } },
        ),
    ],
    ['a page without the private cache policy', () => HttpResponse.json(GIT_LINKS_PAGE)],
  ])('degrades %s to a detail without development', async (_label, reply) => {
    taskService('get', '/internal/v1/tasks/CAD-483/detail', () =>
      HttpResponse.json(taskDetailCore() as JsonBodyType),
    );
    taskService('get', '/internal/v1/tasks/CAD-483/comments', () =>
      HttpResponse.json(COMMENTS_PAGE),
    );
    integrationService(reply, false);

    const response = await send('get', '/v1/tasks/{taskKey}/detail', '/v1/tasks/CAD-483/detail');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      ...taskDetailCore(),
      comments: COMMENTS_PAGE,
      partial: ['development'],
    });
    expect(response.headers.etag).toBe(`"${String(taskDetailCore().task.version)}"`);
  });

  it('degrades Git links slower than the part deadline to a detail without development', async () => {
    taskService('get', '/internal/v1/tasks/CAD-483/detail', () =>
      HttpResponse.json(taskDetailCore() as JsonBodyType),
    );
    taskService('get', '/internal/v1/tasks/CAD-483/comments', () =>
      HttpResponse.json(COMMENTS_PAGE),
    );
    integrationService(async () => {
      await delay(1200);
      return gitLinksAnswer();
    });

    const started = Date.now();
    const response = await send('get', '/v1/tasks/{taskKey}/detail', '/v1/tasks/CAD-483/detail');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      ...taskDetailCore(),
      comments: COMMENTS_PAGE,
      partial: ['development'],
    });
    expect(Date.now() - started).toBeLessThan(1200);
    await delay(500);
  });

  it('never reads the Git links of a detail whose core fails', async () => {
    taskService('get', '/internal/v1/tasks/CAD-483/detail', () =>
      HttpResponse.json(
        { type: 'about:blank', title: 'Not Found', status: 404, code: 'task.not-found' },
        { status: 404, headers: { 'Content-Type': 'application/problem+json' } },
      ),
    );
    taskService('get', '/internal/v1/tasks/CAD-483/comments', () =>
      HttpResponse.json(COMMENTS_PAGE),
    );

    const response = await send('get', '/v1/tasks/{taskKey}/detail', '/v1/tasks/CAD-483/detail');

    expect(response.status).toBe(404);
    expect(integrationCalls).toHaveLength(0);
  });

  it('lists the Git links of a task after task-service let the caller read it', async () => {
    taskService('get', '/internal/v1/tasks/CAD-483', () =>
      HttpResponse.json({
        ...(responseExample('get', '/v1/tasks/{taskKey}', 200) as Record<string, JsonBodyType>),
        key: 'CAD-483',
      }),
    );
    integrationService(gitLinksAnswer);

    const response = await send(
      'get',
      '/v1/tasks/{taskKey}/git-links',
      '/v1/tasks/CAD-483/git-links?limit=3',
      { headers: { 'If-Organization-Match': ATELIER_NORD_ID } },
    );

    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.body).toEqual(GIT_LINKS_PAGE);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(taskCalls.map((call: TaskCall) => call.route)).toEqual([
      'GET /internal/v1/tasks/CAD-483',
    ]);
    expect(integrationCalls.map((call: TaskCall) => call.route)).toEqual([
      'GET /internal/v1/tasks/CAD-483/git-links?limit=3',
    ]);
    expect(integrationCalls[0]?.principal).toMatchObject({
      actor: { type: 'user', id: CAMILLE.id },
      organizationId: ATELIER_NORD_ID,
    });
  });

  it('answers the Git links of a task the caller does not see 404 without reading them', async () => {
    taskService('get', '/internal/v1/tasks/CAD-999', () =>
      HttpResponse.json(
        { type: 'about:blank', title: 'Not Found', status: 404, code: 'task.not-found' },
        { status: 404, headers: { 'Content-Type': 'application/problem+json' } },
      ),
    );

    const response = await send(
      'get',
      '/v1/tasks/{taskKey}/git-links',
      '/v1/tasks/CAD-999/git-links',
    );

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: 'task.not-found', title: 'Tâche introuvable.' });
    expect(integrationCalls).toHaveLength(0);
  });

  it('reads "Accueil" for the user of the session, on the today of the caller', async () => {
    taskService('get', `/internal/v1/users/${CAMILLE.id}/home`, () =>
      HttpResponse.json(responseExample('get', '/v1/me/home', 200) as JsonBodyType),
    );

    const response: request.Response = await send(
      'get',
      '/v1/me/home',
      '/v1/me/home?today=2026-11-18',
    );

    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(taskCalls.map((call: TaskCall) => call.route)).toEqual([
      `GET /internal/v1/users/${CAMILLE.id}/home?today=2026-11-18`,
    ]);
  });

  it('relays the filters of a list as declared, the array ones comma-separated', async () => {
    taskService('get', `/internal/v1/lists/${LIST_ID}/tasks`, () =>
      HttpResponse.json(responseExample('get', '/v1/lists/{listId}/tasks', 200) as JsonBodyType),
    );

    const response: request.Response = await send(
      'get',
      '/v1/lists/{listId}/tasks',
      `/v1/lists/${LIST_ID}/tasks?status=progress,review&assignee=me&sort=-dueDate`,
    );

    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(taskCalls.map((call: TaskCall) => call.route)).toEqual([
      `GET /internal/v1/lists/${LIST_ID}/tasks?status=progress,review&assignee=me&level=roots&sort=-dueDate&limit=50`,
    ]);
  });

  it('relays If-Match on a change, and a stale version as 412 with its French title', async () => {
    taskService('patch', '/internal/v1/tasks/CAD-482', () =>
      HttpResponse.json(
        {
          type: 'about:blank',
          title: 'Precondition Failed',
          status: 412,
          code: 'request.version-mismatch',
          details: { version: 14 },
        },
        { status: 412, headers: { 'Content-Type': 'application/problem+json' } },
      ),
    );

    const response: request.Response = await send(
      'patch',
      '/v1/tasks/{taskKey}',
      '/v1/tasks/CAD-482',
      { body: { status: 'review' }, headers: { 'If-Match': '"12"' } },
    );

    expect(response.status).toBe(412);
    expect(response.body).toMatchObject({
      code: 'request.version-mismatch',
      title: 'Ces informations ont été modifiées entre-temps : rechargez la page.',
      details: { version: 14 },
    });
    expect(taskCalls[0]?.headers.get('If-Match')).toBe('"12"');
  });

  it('removes a checklist item as the session user, relaying If-Match and answering 204 with the ETag', async () => {
    const itemId = '019a7c00-1a2b-7c3d-8e4f-5a6b7c8d9e10';
    taskService(
      'delete',
      `/internal/v1/tasks/CAD-482/checklist-items/${itemId}`,
      () => new Response(null, { status: 204, headers: { ETag: '"15"' } }),
    );

    const response: request.Response = await send(
      'delete',
      '/v1/tasks/{taskKey}/checklist-items/{checklistItemId}',
      `/v1/tasks/CAD-482/checklist-items/${itemId}`,
      { headers: { 'If-Match': '"14"' } },
    );

    expect(response.status, JSON.stringify(response.body)).toBe(204);
    expect(response.headers.etag).toBe('"15"');
    expect(response.text).toBe('');
    expect(taskCalls).toHaveLength(1);
    expect(taskCalls[0]?.route).toBe(`DELETE /internal/v1/tasks/CAD-482/checklist-items/${itemId}`);
    expect(taskCalls[0]?.headers.get('If-Match')).toBe('"14"');
    expect(taskCalls[0]?.principal).toMatchObject({
      actor: { type: 'user', id: CAMILLE.id },
      organizationId: ATELIER_NORD_ID,
    });
  });

  it('answers the removal of an item the task no longer has 404 checklist-item.not-found', async () => {
    const itemId = '019a7c00-1a2b-7c3d-8e4f-5a6b7c8d9e11';
    taskService('delete', `/internal/v1/tasks/CAD-482/checklist-items/${itemId}`, () =>
      HttpResponse.json(
        { type: 'about:blank', title: 'Not Found', status: 404, code: 'checklist-item.not-found' },
        { status: 404, headers: { 'Content-Type': 'application/problem+json' } },
      ),
    );

    const response: request.Response = await send(
      'delete',
      '/v1/tasks/{taskKey}/checklist-items/{checklistItemId}',
      `/v1/tasks/CAD-482/checklist-items/${itemId}`,
    );

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: 'checklist-item.not-found' });
    expect(taskCalls).toHaveLength(1);
    expect(taskCalls[0]?.headers.get('If-Match')).toBeNull();
  });

  it('answers a checklist item removal task-service does not serve yet as an unavailable upstream', async () => {
    const itemId = '019a7c00-1a2b-7c3d-8e4f-5a6b7c8d9e12';
    taskService('delete', `/internal/v1/tasks/CAD-482/checklist-items/${itemId}`, () =>
      HttpResponse.json(
        { type: 'about:blank', title: 'Not Found', status: 404, code: 'http.not-found' },
        { status: 404, headers: { 'Content-Type': 'application/problem+json' } },
      ),
    );

    const response: request.Response = await send(
      'delete',
      '/v1/tasks/{taskKey}/checklist-items/{checklistItemId}',
      `/v1/tasks/CAD-482/checklist-items/${itemId}`,
    );

    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({
      code: 'upstream.failed',
      details: { service: 'task-service' },
    });
  });

  describe('GET /v1/attachments/largest over HTTP', () => {
    const readable = {
      id: '019a7004-3b2c-7d4e-8f5a-6b7c8d9e0f21',
      taskKey: 'CAD-482',
      fileName: 'Visite-chantier-Roubaix.mp4',
      contentType: 'video/mp4',
      sizeBytes: 25165824,
      authorUserId: CAMILLE.id,
      uploadedAt: '2026-10-21T14:12:00Z',
      version: 1,
    };
    const unreadable = {
      id: '019a7004-3b2c-7d4e-8f5a-6b7c8d9e0f99',
      taskKey: 'RH-12',
      fileName: 'Contrat-confidentiel.pdf',
      contentType: 'application/pdf',
      sizeBytes: 23068672,
      authorUserId: null,
      uploadedAt: '2026-09-03T16:20:00Z',
      version: 2,
    };
    /** A call of organization-service, storage-service or task-service, with its verified token. */
    interface Received {
      readonly service: string;
      readonly route: string;
      readonly body?: unknown;
      readonly principal: InternalPrincipal;
    }
    let received: Received[] = [];

    /**
     * Answers the three calls of the route, recording them with their verified internal token.
     *
     * @param role - Role organization-service answers.
     * @param page - Page storage-service answers.
     * @param visibility - Answer of the visibility decision.
     */
    async function upstreams(
      role: string,
      page: { items: readonly object[]; nextCursor: string | null },
      visibility: () => Response,
    ): Promise<void> {
      const verifierOf = (audience: string) =>
        InternalTokenVerifier.create({
          audience,
          trustedIssuers: { [GATEWAY_ISSUER]: [keys.publicJwk] },
        });
      const organizationVerifier = await verifierOf('organization-service');
      const storageVerifier = await verifierOf('storage-service');
      const token = (call: Request) =>
        (call.headers.get('Authorization') ?? '').replace(/^Bearer /u, '');
      received = [];
      network.use(
        http.get(`${ORGANIZATION_URL}/internal/v1/organization`, async ({ request: call }) => {
          received.push({
            service: 'organization-service',
            route: 'GET /internal/v1/organization',
            principal: await organizationVerifier.verify(token(call)),
          });
          return HttpResponse.json({
            id: ATELIER_NORD_ID,
            name: 'Atelier Nord',
            slug: 'atelier-nord',
            description: null,
            website: null,
            defaultLanguage: 'fr',
            plan: 'free',
            memberCount: 18,
            role,
            createdAt: '2026-03-02T09:00:00Z',
            version: 3,
          });
        }),
        http.get(`${STORAGE_URL}/internal/v1/attachments/largest`, async ({ request: call }) => {
          const url = new URL(call.url);
          received.push({
            service: 'storage-service',
            route: `GET ${decodeURIComponent(`${url.pathname}${url.search}`)}`,
            principal: await storageVerifier.verify(token(call)),
          });
          return HttpResponse.json(page as JsonBodyType);
        }),
        http.post(`${TASK_URL}/internal/v1/tasks/visibility`, async ({ request: call }) => {
          received.push({
            service: 'task-service',
            route: 'POST /internal/v1/tasks/visibility',
            body: (await call.clone().json()) as unknown,
            principal: await verifier.verify(token(call)),
          });
          return visibility();
        }),
      );
    }

    it('redacts unreadable files after one visibility call, with the session user and organization upstream', async () => {
      await upstreams('admin', { items: [readable, unreadable], nextCursor: null }, () =>
        HttpResponse.json({ visibleTaskKeys: ['CAD-482'] }),
      );

      const response = await send(
        'get',
        '/v1/attachments/largest',
        '/v1/attachments/largest?limit=2',
      );

      expect(response.status, JSON.stringify(response.body)).toBe(200);
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(response.body).toEqual({
        items: [
          { redacted: false, ...readable },
          { redacted: true, sizeBytes: unreadable.sizeBytes, uploadedAt: unreadable.uploadedAt },
        ],
        nextCursor: null,
      });
      for (const secret of [
        unreadable.id,
        unreadable.taskKey,
        unreadable.fileName,
        'application/pdf',
      ]) {
        expect(response.text).not.toContain(secret);
      }
      expect(received.map(({ service, route }) => `${service} ${route}`)).toEqual([
        'organization-service GET /internal/v1/organization',
        'storage-service GET /internal/v1/attachments/largest?limit=2',
        'task-service POST /internal/v1/tasks/visibility',
      ]);
      expect(received[2]?.body).toEqual({ taskKeys: ['CAD-482', 'RH-12'] });
      for (const { principal } of received) {
        expect(principal).toMatchObject({
          actor: { type: 'user', id: CAMILLE.id },
          organizationId: ATELIER_NORD_ID,
        });
      }
    });

    it('answers an empty page with a sealed cursor that opens on the next request', async () => {
      await upstreams('owner', { items: [], nextCursor: 'storage-cursor-019a7004' }, () =>
        HttpResponse.json({ visibleTaskKeys: [] }),
      );

      const first = await send('get', '/v1/attachments/largest', '/v1/attachments/largest');

      expect(first.status).toBe(200);
      const { items, nextCursor: sealed } = first.body as { items: unknown[]; nextCursor: string };
      expect(items).toEqual([]);
      expect(sealed).not.toContain('storage-cursor');
      expect(received.map(({ service }) => service)).toEqual([
        'organization-service',
        'storage-service',
      ]);

      await upstreams('owner', { items: [], nextCursor: null }, () =>
        HttpResponse.json({ visibleTaskKeys: [] }),
      );
      const second = await send(
        'get',
        '/v1/attachments/largest',
        `/v1/attachments/largest?cursor=${encodeURIComponent(sealed)}`,
      );

      expect(second.status).toBe(200);
      expect(second.body).toEqual({ items: [], nextCursor: null });
      expect(received[1]?.route).toBe(
        'GET /internal/v1/attachments/largest?cursor=storage-cursor-019a7004&limit=50',
      );
    });

    it('seals a 4 KB storage cursor and relays it unchanged on the next request', async () => {
      const long = `storage-${'0123456789abcdef'.repeat(256)}`;
      await upstreams('owner', { items: [], nextCursor: long }, () =>
        HttpResponse.json({ visibleTaskKeys: [] }),
      );

      const first = await send('get', '/v1/attachments/largest', '/v1/attachments/largest');
      const { nextCursor: sealed } = first.body as { nextCursor: string };
      expect(first.status).toBe(200);
      expect(sealed).toMatch(/^[A-Za-z0-9_-]+$/u);
      expect(sealed).not.toContain('0123456789abcdef');

      await upstreams('owner', { items: [], nextCursor: null }, () =>
        HttpResponse.json({ visibleTaskKeys: [] }),
      );
      const second = await send(
        'get',
        '/v1/attachments/largest',
        `/v1/attachments/largest?cursor=${sealed}`,
      );

      expect(second.status).toBe(200);
      expect(received[1]?.route).toBe(
        `GET /internal/v1/attachments/largest?cursor=${long}&limit=50`,
      );
    });

    it('lets Node.js refuse a sealed cursor that no longer fits in its 16 KiB of request headers', async () => {
      const huge = 'x'.repeat(12_500);
      await upstreams('owner', { items: [], nextCursor: huge }, () =>
        HttpResponse.json({ visibleTaskKeys: [] }),
      );

      // Any storage cursor is sealed and answered: the response body has no such bound.
      const first = await send('get', '/v1/attachments/largest', '/v1/attachments/largest');
      const { nextCursor: sealed } = first.body as { nextCursor: string };
      expect(first.status).toBe(200);
      expect(sealed.length).toBeGreaterThan(16_384);

      // Sending it back exceeds the HTTP parser limit: Node.js answers 431 before any route, so
      // nothing reaches organization-service, storage-service or task-service.
      received = [];
      const second = await request(server)
        .get(`/v1/attachments/largest?cursor=${sealed}`)
        .set('Cookie', `__Host-cw_session=${SESSION}`);

      expect(second.status).toBe(431);
      expect(received).toEqual([]);
    });

    it('answers 503 task.visibility-unavailable when task-service cannot decide', async () => {
      await upstreams('owner', { items: [readable, unreadable], nextCursor: null }, () =>
        HttpResponse.json(
          {
            type: 'about:blank',
            title: 'Service Unavailable',
            status: 503,
            code: 'task.visibility-unavailable',
          },
          { status: 503, headers: { 'Content-Type': 'application/problem+json' } },
        ),
      );

      const response = await send('get', '/v1/attachments/largest', '/v1/attachments/largest');

      expect(response.status).toBe(503);
      expect(response.body).toMatchObject({
        code: 'task.visibility-unavailable',
        details: { service: 'task-service' },
      });
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(response.text).not.toContain(readable.fileName);
    });

    it('refuses a member before reading storage', async () => {
      await upstreams('member', { items: [readable], nextCursor: null }, () =>
        HttpResponse.json({ visibleTaskKeys: ['CAD-482'] }),
      );

      const response = await send('get', '/v1/attachments/largest', '/v1/attachments/largest');

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: 'organization.role-forbidden' });
      expect(received.map(({ service }) => service)).toEqual(['organization-service']);
    });
  });

  it('answers a task the caller does not see 404 task.not-found, as task-service does', async () => {
    taskService('get', '/internal/v1/tasks/CAD-999', () =>
      HttpResponse.json(
        { type: 'about:blank', title: 'Not Found', status: 404, code: 'task.not-found' },
        { status: 404, headers: { 'Content-Type': 'application/problem+json' } },
      ),
    );

    const response: request.Response = await send(
      'get',
      '/v1/tasks/{taskKey}',
      '/v1/tasks/CAD-999',
    );

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: 'task.not-found', title: 'Tâche introuvable.' });
  });

  it('refuses a write of a token holding tasks:read only, without calling task-service', async () => {
    const response: request.Response = await send(
      'post',
      '/v1/tasks/{taskKey}/labels/add',
      '/v1/tasks/CAD-482/labels/add',
      { body: { name: 'Sécurité' }, bearer: READ_TOKEN },
    );

    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: 'auth.scope-missing' });
    expect(taskCalls).toHaveLength(0);
  });

  it('writes no session token or internal token into the logs', () => {
    const logs: string = logLines.join('\n');

    expect(logs).not.toContain(SESSION);
    expect(logs).not.toContain(READ_TOKEN);
    expect(logs).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}\./u);
  });
  it('returns the core and marks only comments partial when comments are unavailable', async () => {
    taskService('get', '/internal/v1/tasks/CAD-483/detail', () =>
      HttpResponse.json(taskDetailCore() as JsonBodyType),
    );
    taskService('get', '/internal/v1/tasks/CAD-483/comments', () =>
      HttpResponse.json(
        { type: 'about:blank', title: 'Unavailable', status: 503, code: 'service.unavailable' },
        { status: 503, headers: { 'Content-Type': 'application/problem+json' } },
      ),
    );

    const response = await send('get', '/v1/tasks/{taskKey}/detail', '/v1/tasks/CAD-483/detail');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      ...taskDetailCore(),
      development: GIT_LINKS_PAGE,
      partial: ['comments'],
    });
    expect(response.body).not.toHaveProperty('comments');
    expect(response.headers.etag).toBe(`"${String(taskDetailCore().task.version)}"`);
    expect(taskCalls.map((call: TaskCall) => call.route)).toEqual(
      expect.arrayContaining([
        'GET /internal/v1/tasks/CAD-483/detail',
        'GET /internal/v1/tasks/CAD-483/comments?limit=50',
      ]),
    );
  });
});
