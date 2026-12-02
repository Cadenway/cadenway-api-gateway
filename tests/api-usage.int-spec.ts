import { Writable } from 'node:stream';

import { ProblemException } from '@cadenway/nest-common';
import type { OutgoingEvent, PublishedEvent } from '@cadenway/nest-messaging';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { IdentityServiceClient } from '../src/clients/identity-service.client.js';
import { OrganizationServiceClient } from '../src/clients/organization-service.client.js';
import { createGatewayApplication } from '../src/gateway-application.js';
import type { ApiUsageMeter } from '../src/modules/api-usage/application/services/api-usage/api-usage-meter.service.js';
import { API_USAGE_EVENT_PUBLISHER } from '../src/modules/api-usage/composition/tokens/api-usage/api-usage-event-publisher.token.js';
import { API_USAGE_METER } from '../src/modules/api-usage/composition/tokens/api-usage/api-usage-meter.token.js';
import type { RequestCounter } from '../src/modules/rate-limit/application/ports/outbound/counters/requests/request-counter.port.js';
import { ANONYMOUS_REQUEST_COUNTER } from '../src/modules/rate-limit/composition/tokens/addresses/anonymous-request-counter.token.js';
import { BEARER_FAILURE_COUNTER } from '../src/modules/rate-limit/composition/tokens/addresses/bearer-failure-counter.token.js';
import { REQUEST_COUNTER } from '../src/modules/rate-limit/composition/tokens/requests/request-counter.token.js';
import {
  ATELIER_NORD_ID,
  CAMILLE_ORGANIZATION_TOKEN,
  createFakeIdentity,
  MEMBERS_API_TOKEN,
  MEMBERS_TOKEN,
  TASKS_TOKEN,
} from './support/fake-identity.js';
import { CAMILLE_MEMBER, createFakeOrganization } from './support/fake-organization.js';
import { expectPublicResponse } from './support/public-contract.js';
import { createFakeCounter, type FakeCounter } from './support/route-application.js';
import { testConfig } from './support/test-environment.js';

/** A NATS address nothing listens on: the broker of these tests is unreachable. */
const UNREACHABLE_NATS = 'nats://127.0.0.1:1';

/**
 * The log lines of every gateway of this file. The logger of the kit keeps the destination of
 * the first application of the process, so all of them write to the same sink.
 */
const lines: string[] = [];

/** A log destination that keeps the lines, to read the metering signals. */
function sink(): Writable {
  return new Writable({
    write(chunk: Buffer, _encoding: BufferEncoding, done: () => void): void {
      lines.push(...chunk.toString('utf8').split('\n').filter(Boolean));
      done();
    },
  });
}

/**
 * Creates the gateway with fake counters and internal services, as `main.ts` would serve it
 * (default root module), without initializing it.
 */
async function gateway(
  environment: Readonly<Record<string, string>>,
): Promise<{ app: NestExpressApplication; credentialCounter: FakeCounter }> {
  const app = await createGatewayApplication(testConfig(environment), sink());
  const credentialCounter = createFakeCounter();
  Object.assign(app.get<symbol, RequestCounter>(REQUEST_COUNTER), credentialCounter);
  for (const token of [ANONYMOUS_REQUEST_COUNTER, BEARER_FAILURE_COUNTER]) {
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
  return { app, credentialCounter };
}

/** Lists the members with a bearer token, a session cookie or nothing. */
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

describe('API usage metering, on, with a broker that acknowledges', () => {
  /**
   * The fake at the broker boundary: `publishEnvelope` of the background publisher, which hands
   * the event to the `EventPublisher` of `@cadenway/nest-messaging` once NATS is open. The
   * integration setup of this repository has Redis only, no NATS, so the publication stops here;
   * the guards, the meter, the scheduler and the adapter that validates and routes the record are
   * the real code.
   */
  const publishEnvelope = vi.fn((event: OutgoingEvent): Promise<PublishedEvent> =>
    Promise.resolve({
      id: event.payload.id,
      stream: event.stream,
      streamSequence: 1,
      duplicate: false,
    }),
  );
  let app: NestExpressApplication;
  let server: App;
  let credentialCounter: FakeCounter;
  let closed = false;

  beforeAll(async () => {
    ({ app, credentialCounter } = await gateway({
      API_USAGE_METERING_ENABLED: 'true',
      NATS_URL: UNREACHABLE_NATS,
    }));
    const events: object = app.get(API_USAGE_EVENT_PUBLISHER);
    Object.assign(events, {
      publishEnvelope,
      start: (): void => undefined,
      stop: (): Promise<void> => Promise.resolve(),
    });
    Object.defineProperty(events, 'connected', { value: true });
    await app.init();
    server = app.getHttpServer();
  });

  afterAll(async () => {
    if (!closed) await app.close();
  });

  it('publishes the admitted token calls, whatever the answer, and nothing else, on shutdown', async () => {
    const organization = app.get(OrganizationServiceClient);
    const statuses: number[] = [];
    for (let call = 0; call < 3; call += 1) {
      statuses.push((await listMembers(server, { bearer: `Bearer ${MEMBERS_TOKEN}` })).status);
    }
    vi.spyOn(organization, 'listMembers').mockRejectedValueOnce(
      new ProblemException({
        status: 503,
        code: 'upstream.unavailable',
        details: { service: 'organization-service' },
      }),
    );
    statuses.push((await listMembers(server, { bearer: `Bearer ${MEMBERS_TOKEN}` })).status);
    // Not counted: a session, an unknown token, a missing scope and an exhausted rate limit.
    for (const credential of [
      { cookie: `__Host-cw_session=${CAMILLE_ORGANIZATION_TOKEN}` },
      { bearer: 'Bearer cw_pat_UnknownTokenNumber000000000000000001' },
      { bearer: `Bearer ${TASKS_TOKEN}` },
    ]) {
      statuses.push((await listMembers(server, credential)).status);
    }
    credentialCounter.consume.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 3 });
    statuses.push((await listMembers(server, { bearer: `Bearer ${MEMBERS_TOKEN}` })).status);

    expect(statuses).toEqual([200, 200, 200, 503, 200, 401, 403, 429]);
    expect(publishEnvelope).not.toHaveBeenCalled();

    await app.close();
    closed = true;

    expect(publishEnvelope).toHaveBeenCalledOnce();
    const event = publishEnvelope.mock.calls[0]?.[0];
    expect(event).toMatchObject({
      name: 'api-usage.recorded.v1',
      subject: 'evt.api-usage.recorded.v1',
      stream: 'EVENTS',
      traceparent: null,
      payload: {
        organizationId: ATELIER_NORD_ID,
        apiTokenId: MEMBERS_API_TOKEN.apiTokenId,
        actor: { type: 'system', id: 'api-gateway' },
        version: 1,
        calls: 4,
      },
    });
    expect(JSON.stringify(event)).not.toContain('cw_pat_');
  });
});

describe('API usage metering, on, with NATS unreachable', () => {
  let app: NestExpressApplication;
  let server: App;
  let startupMs: number;

  beforeAll(async () => {
    ({ app } = await gateway({ API_USAGE_METERING_ENABLED: 'true', NATS_URL: UNREACHABLE_NATS }));
    const started = Date.now();
    await app.init();
    startupMs = Date.now() - started;
    server = app.getHttpServer();
  });

  afterAll(async () => {
    await app.close();
  });

  it('starts and serves without waiting for NATS, counts the calls and caps the failed backlog', async () => {
    expect(startupMs).toBeLessThan(5000);
    lines.length = 0;
    const health = await request(server).get('/health/live');
    expect(health.status).toBe(200);
    for (let call = 0; call < 2; call += 1) {
      const response = await listMembers(server, { bearer: `Bearer ${MEMBERS_TOKEN}` });
      expect(response.status).toBe(200);
    }
    const meter = app.get<symbol, ApiUsageMeter>(API_USAGE_METER);
    expect(meter.openWindows).toBe(1);

    // Seventy more tokens of the organization, then every window is closed and published while
    // the broker is not connected: each attempt fails at once and only 60 are kept.
    for (let token = 0; token < 70; token += 1) {
      meter.record({
        organizationId: ATELIER_NORD_ID,
        apiTokenId: `019a7005-6f7a-7b8c-9d0e-${String(token).padStart(12, '0')}`,
      });
    }
    await meter.flush(300);

    expect(meter.failedWindows).toBe(60);
    const dropped = lines.filter((line) => line.includes('api usage window dropped'));
    expect(dropped).toHaveLength(11);
    expect(dropped.every((line) => line.includes('"droppedCalls"'))).toBe(true);
    expect(lines.some((line) => line.includes('api usage cannot be published'))).toBe(true);
    expect(lines.join('\n')).not.toContain(MEMBERS_API_TOKEN.apiTokenId);
  });
});

describe('API usage metering, off', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    // No NATS variable and no broker anywhere.
    ({ app } = await gateway({}));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('starts without a broker, serves token calls and keeps no meter', async () => {
    const response = await listMembers(app.getHttpServer(), { bearer: `Bearer ${MEMBERS_TOKEN}` });

    expect(response.status).toBe(200);
    expect(app.get(API_USAGE_METER)).toBeNull();
    expect(app.get(API_USAGE_EVENT_PUBLISHER)).toBeNull();
  });
});
