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
  IMPORT_ID,
  IMPORT_REPORT_CSV,
  IMPORT_UPLOAD_ID,
  importExample,
} from './support/fake-task.js';
import { expectPublicResponse, type SpecMethod } from './support/public-contract.js';
import { redisImage } from './support/redis-image.js';
import {
  ALLOWED_ORIGIN,
  GATEWAY_ISSUER,
  generateSigningKeys,
  testConfig,
} from './support/test-environment.js';

const IDENTITY_URL = 'http://identity-service.test';
const TASK_URL = 'http://task-service.test';
const STORAGE_URL = 'http://storage-service.test';
const SESSION = 'import-session';
const DECLARATION = {
  source: 'trello',
  fileName: ' produit.json ',
  contentType: 'application/json',
  sizeBytes: 2457600,
};
const RESERVATION = {
  uploadId: IMPORT_UPLOAD_ID,
  source: 'trello',
  fileName: 'produit.json',
  contentType: 'application/json',
  sizeBytes: 2457600,
  expiresAt: '2026-11-08T10:15:00Z',
};
const SIGNED_TICKET = 'signed-ticket-that-never-reaches-a-log';
const SIGNED_UPLOAD = {
  uploadId: IMPORT_UPLOAD_ID,
  method: 'POST',
  url: 'https://files.example.com/fixtures/import-upload?signature=never-logged',
  fields: { ticket: SIGNED_TICKET },
  expiresAt: '2026-11-08T10:15:00Z',
};

/** One call an internal service received, with the internal token it verified. */
interface ReceivedCall {
  readonly service: 'task-service' | 'storage-service';
  readonly principal: InternalPrincipal;
  readonly method: string;
  readonly path: string;
  readonly headers: Headers;
  readonly body: string;
}

describe('import routes through the public gateway', () => {
  const network = setupServer();
  const calls: ReceivedCall[] = [];
  const introspections: unknown[] = [];
  const logs: string[] = [];
  let taskVerifier: InternalTokenVerifier;
  let storageVerifier: InternalTokenVerifier;
  let redis: StartedRedisContainer;
  let app: NestExpressApplication;
  let server: App;
  let task: (call: Request, path: string) => Response | Promise<Response>;
  let storage: (call: Request) => Response | Promise<Response>;

  /** Sends a session request from the web application and checks it against the contract. */
  async function send(
    method: Exclude<SpecMethod, 'query' | 'put' | 'patch' | 'delete'>,
    path: string,
    url: string,
    options: { readonly body?: object; readonly headers?: Readonly<Record<string, string>> } = {},
  ): Promise<request.Response> {
    let pending = request(server)[method](url).set('Cookie', `__Host-cw_session=${SESSION}`);
    if (method === 'post') pending = pending.set('Origin', ALLOWED_ORIGIN);
    for (const [name, value] of Object.entries(options.headers ?? {})) {
      pending = pending.set(name, value);
    }
    const response = options.body === undefined ? await pending : await pending.send(options.body);
    expectPublicResponse(method, path, response);
    return response;
  }

  /** The import answered by task-service with its strong ETag. */
  function importAnswer(status: number): Response {
    return HttpResponse.json(importExample(), {
      status,
      headers: { ETag: '"1"', Location: `/internal/v1/imports/${IMPORT_ID}` },
    });
  }

  beforeAll(async () => {
    const keys = generateSigningKeys();
    taskVerifier = await InternalTokenVerifier.create({
      audience: 'task-service',
      trustedIssuers: { [GATEWAY_ISSUER]: [keys.publicJwk] },
    });
    storageVerifier = await InternalTokenVerifier.create({
      audience: 'storage-service',
      trustedIssuers: { [GATEWAY_ISSUER]: [keys.publicJwk] },
    });
    redis = await new RedisContainer(redisImage()).start();
    network.listen({ onUnhandledFrame: 'bypass' });
    network.use(
      http.post(`${IDENTITY_URL}/internal/v1/tokens/introspect`, async ({ request: call }) => {
        introspections.push(await call.json());
        return HttpResponse.json({
          active: true,
          tokenType: 'session',
          sessionId: '019a6a2e-4b1c-7d3e-8f5a-2c9b7e1d4a61',
          userId: CAMILLE.id,
          organizationId: ATELIER_NORD_ID,
          role: 'member',
          scopes: ['tasks:read', 'tasks:write'],
          expiresAt: '2026-12-08T13:07:00Z',
        });
      }),
      http.all(`${TASK_URL}/internal/v1/*`, async ({ request: call }) => {
        const url = new URL(call.url);
        calls.push({
          service: 'task-service',
          principal: await taskVerifier.verify(
            (call.headers.get('Authorization') ?? '').replace(/^Bearer /u, ''),
          ),
          method: call.method,
          path: `${url.pathname}${url.search}`,
          headers: call.headers,
          body: await call.clone().text(),
        });
        return task(call, url.pathname);
      }),
      http.all(`${STORAGE_URL}/internal/v1/*`, async ({ request: call }) => {
        calls.push({
          service: 'storage-service',
          principal: await storageVerifier.verify(
            (call.headers.get('Authorization') ?? '').replace(/^Bearer /u, ''),
          ),
          method: call.method,
          path: new URL(call.url).pathname,
          headers: call.headers,
          body: await call.clone().text(),
        });
        return storage(call);
      }),
    );
    const sink = new Writable({
      write(chunk: Buffer, _encoding: BufferEncoding, done: () => void): void {
        logs.push(chunk.toString('utf8'));
        done();
      },
    });
    app = await createGatewayApplication(
      testConfig(
        {
          REDIS_URL: redis.getConnectionUrl(),
          IDENTITY_SERVICE_URL: IDENTITY_URL,
          TASK_SERVICE_URL: TASK_URL,
          STORAGE_SERVICE_URL: STORAGE_URL,
        },
        keys,
      ),
      sink,
    );
    await app.init();
    server = app.getHttpServer();
  });

  beforeEach(() => {
    calls.length = 0;
    introspections.length = 0;
    logs.length = 0;
    task = (_call, path) => {
      if (path === '/internal/v1/import-uploads') {
        return HttpResponse.json(RESERVATION, {
          status: 201,
          headers: { Location: `/internal/v1/import-uploads/${IMPORT_UPLOAD_ID}` },
        });
      }
      if (path === '/internal/v1/imports') return importAnswer(201);
      if (path.endsWith('/start')) return importAnswer(202);
      if (path.endsWith('/report')) {
        return new HttpResponse(IMPORT_REPORT_CSV, {
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="import-${IMPORT_ID}.csv"`,
          },
        });
      }
      return importAnswer(200);
    };
    storage = () => HttpResponse.json(SIGNED_UPLOAD, { headers: { 'Cache-Control': 'no-store' } });
  });

  afterAll(async () => {
    await app.close();
    network.close();
    await redis.stop();
  });

  it('reserves with task-service, then signs that reservation with Storage, as the user', async () => {
    const response = await send('post', '/v1/import-uploads', '/v1/import-uploads', {
      body: DECLARATION,
      headers: { 'Idempotency-Key': 'upload-key', 'If-Organization-Match': ATELIER_NORD_ID },
    });

    expect(response.status).toBe(201);
    expect(response.body).toEqual(SIGNED_UPLOAD);
    expect(response.headers.location).toBe(`/v1/import-uploads/${IMPORT_UPLOAD_ID}`);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(calls.map((call) => `${call.service} ${call.method} ${call.path}`)).toEqual([
      'task-service POST /internal/v1/import-uploads',
      `storage-service POST /internal/v1/import-sources/${IMPORT_UPLOAD_ID}/transfer`,
    ]);
    expect(calls[0]?.headers.get('Idempotency-Key')).toBe('upload-key');
    expect(JSON.parse(calls[1]?.body ?? '')).toEqual({
      expiresAt: RESERVATION.expiresAt,
      fileName: 'produit.json',
      contentType: 'application/json',
      sizeBytes: 2457600,
    });
    for (const call of calls) {
      expect(call.principal).toMatchObject({
        actor: { type: 'user', id: CAMILLE.id },
        organizationId: ATELIER_NORD_ID,
      });
    }
    expect(introspections).toEqual([{ token: SESSION, recordActivity: true }]);
    expect(logs.join('')).not.toContain(SIGNED_TICKET);
    expect(logs.join('')).not.toContain('never-logged');
  });

  it('creates, starts and reads an import, then streams its report', async () => {
    const created = await send('post', '/v1/imports', '/v1/imports', {
      body: {
        uploadId: IMPORT_UPLOAD_ID,
        spaceId: importExample().spaceId,
        timeZone: 'Europe/Paris',
      },
      headers: { 'Idempotency-Key': 'import-key' },
    });
    expect(created.status).toBe(201);
    expect(created.headers.location).toBe(`/v1/imports/${IMPORT_ID}`);
    expect(created.headers.etag).toBe('"1"');

    const started = await send(
      'post',
      '/v1/imports/{importId}/start',
      `/v1/imports/${IMPORT_ID}/start`,
      {
        body: { statusMapping: [{ value: 'À faire', status: 'todo' }] },
        headers: { 'If-Match': '"1"' },
      },
    );
    expect(started.status).toBe(202);

    const read = await send('get', '/v1/imports/{importId}', `/v1/imports/${IMPORT_ID}`);
    expect(read.status).toBe(200);
    expect(read.headers['cache-control']).toBe('private, no-store');

    const report = await send(
      'get',
      '/v1/imports/{importId}/report',
      `/v1/imports/${IMPORT_ID}/report`,
    );
    expect(report.status).toBe(200);
    expect(report.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(report.headers['content-disposition']).toBe(
      `attachment; filename="import-${IMPORT_ID}.csv"`,
    );
    expect(Buffer.from(report.text, 'utf8').equals(Buffer.from(IMPORT_REPORT_CSV, 'utf8'))).toBe(
      true,
    );
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      'POST /internal/v1/imports',
      `POST /internal/v1/imports/${IMPORT_ID}/start`,
      `GET /internal/v1/imports/${IMPORT_ID}`,
      `GET /internal/v1/imports/${IMPORT_ID}/report`,
    ]);
    expect(calls[0]?.headers.get('Idempotency-Key')).toBe('import-key');
    expect(calls[1]?.headers.get('If-Match')).toBe('"1"');
  });

  it('answers 503 upstream.unavailable with Retry-After while task-service does not serve imports', async () => {
    task = () =>
      HttpResponse.json(
        { type: 'about:blank', title: 'Not Found', status: 404, code: 'http.not-found' },
        { status: 404, headers: { 'Content-Type': 'application/problem+json' } },
      );
    const response = await send('get', '/v1/imports', '/v1/imports');

    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({
      code: 'upstream.unavailable',
      details: { service: 'task-service' },
    });
    expect(response.headers['retry-after']).toBe('10');
    expect(response.headers['cache-control']).toBe('private, no-store');
  });

  it('relays 503 storage.unavailable and never answers a signed transfer', async () => {
    storage = () =>
      HttpResponse.json(
        {
          type: 'about:blank',
          title: 'Service Unavailable',
          status: 503,
          code: 'storage.unavailable',
        },
        { status: 503, headers: { 'Content-Type': 'application/problem+json' } },
      );
    const response = await send('post', '/v1/import-uploads', '/v1/import-uploads', {
      body: DECLARATION,
    });

    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({
      code: 'storage.unavailable',
      details: { service: 'storage-service' },
    });
  });

  it('replays one reservation for retries of a declaration sent without an Idempotency-Key', async () => {
    let storageDown = true;
    storage = () =>
      storageDown
        ? HttpResponse.json(
            {
              type: 'about:blank',
              title: 'Service Unavailable',
              status: 503,
              code: 'storage.unavailable',
            },
            { status: 503, headers: { 'Content-Type': 'application/problem+json' } },
          )
        : HttpResponse.json(SIGNED_UPLOAD, { headers: { 'Cache-Control': 'no-store' } });
    const failed = await send('post', '/v1/import-uploads', '/v1/import-uploads', {
      body: DECLARATION,
    });
    storageDown = false;
    const retried = await send('post', '/v1/import-uploads', '/v1/import-uploads', {
      body: DECLARATION,
    });

    expect(failed.status).toBe(503);
    expect(retried.status).toBe(201);
    const keys = calls
      .filter((call) => call.service === 'task-service')
      .map((call) => call.headers.get('Idempotency-Key'));
    expect(keys).toHaveLength(2);
    expect(keys[0]).toMatch(/^cw-gateway-upload\.v1\.[A-Za-z0-9_-]{43}$/u);
    expect(keys[1]).toBe(keys[0]);
    expect(logs.join('')).not.toContain(keys[0] ?? 'no key');
  });

  it('relays a refused reservation without calling Storage', async () => {
    task = () =>
      HttpResponse.json(
        {
          type: 'about:blank',
          title: 'Forbidden',
          status: 403,
          code: 'organization.role-forbidden',
        },
        { status: 403, headers: { 'Content-Type': 'application/problem+json' } },
      );
    const response = await send('post', '/v1/import-uploads', '/v1/import-uploads', {
      body: DECLARATION,
    });

    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: 'organization.role-forbidden' });
    expect(calls.map((call) => call.service)).toEqual(['task-service']);
  });
});
