import { Writable } from 'node:stream';

import { ProblemException } from '@cadenway/nest-common';
import { EventPublisher, type OutgoingEvent, type PublishedEvent } from '@cadenway/nest-messaging';
import { Global, Module, type DynamicModule } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { IdentityServiceClient } from '../src/clients/identity-service.client.js';
import { OrganizationServiceClient } from '../src/clients/organization-service.client.js';
import { createGatewayApplication } from '../src/gateway-application.js';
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

/**
 * The fake at the broker boundary: the `EventPublisher` of `@cadenway/nest-messaging`, which the
 * global `MessagingModule` provides in production. The integration setup of this repository has
 * Redis only, no NATS, so the publication stops here; everything before it (the guards, the meter,
 * the scheduler, the adapter that validates the record against `asyncapi/api-gateway.yaml` and
 * routes it) is the real code.
 */
const publishEnvelope = vi.fn((event: OutgoingEvent): Promise<PublishedEvent> =>
  Promise.resolve({
    id: event.payload.id,
    stream: event.stream,
    streamSequence: 1,
    duplicate: false,
  }),
);

/** Provides the fake publisher globally, as `MessagingModule` does. */
@Global()
@Module({
  providers: [{ provide: EventPublisher, useValue: { publishEnvelope } }],
  exports: [EventPublisher],
})
class FakeMessagingModule {}

/** Silences the log lines of the application under test. */
function sink(): Writable {
  return new Writable({
    write(_chunk: Buffer, _encoding: BufferEncoding, done: () => void): void {
      done();
    },
  });
}

/** Replaces the Redis counters of an application with fakes; returns the credential counter. */
function fakeCounters(app: NestExpressApplication): FakeCounter {
  const credentialCounter = createFakeCounter();
  Object.assign(app.get<symbol, RequestCounter>(REQUEST_COUNTER), credentialCounter);
  for (const token of [ANONYMOUS_REQUEST_COUNTER, BEARER_FAILURE_COUNTER]) {
    Object.assign(app.get<symbol, RequestCounter>(token), createFakeCounter());
  }
  return credentialCounter;
}

describe('API usage metering, on', () => {
  const identity = createFakeIdentity();
  const organization = createFakeOrganization();
  let app: NestExpressApplication;
  let server: App;
  let credentialCounter: FakeCounter;
  let closed = false;

  beforeAll(async () => {
    const root: DynamicModule = { module: AppModule, imports: [FakeMessagingModule] };
    app = await createGatewayApplication(
      testConfig({ API_USAGE_METERING_ENABLED: 'true', NATS_URL: 'nats://127.0.0.1:1' }),
      sink(),
      root,
    );
    credentialCounter = fakeCounters(app);
    identity.lookupStatusMessages.mockResolvedValue([]);
    organization.listMembers.mockResolvedValue({
      items: [CAMILLE_MEMBER],
      nextCursor: null,
      total: 1,
      counts: { owner: 1, admin: 0, member: 0, guest: 0 },
    });
    Object.assign(app.get(IdentityServiceClient), identity);
    Object.assign(app.get(OrganizationServiceClient), organization);
    await app.init();
    server = app.getHttpServer();
  });

  afterAll(async () => {
    if (!closed) await app.close();
  });

  it('publishes the admitted token calls, whatever the answer, and nothing else, on shutdown', async () => {
    const statuses: number[] = [];
    const listMembers = async (authorization?: string, cookie?: string): Promise<void> => {
      let pending = request(server).get('/v1/members');
      if (authorization !== undefined) pending = pending.set('Authorization', authorization);
      if (cookie !== undefined) pending = pending.set('Cookie', cookie);
      const response = await pending;
      expectPublicResponse('get', '/v1/members', response);
      statuses.push(response.status);
    };

    // Counted: three answered calls and one the upstream failed.
    for (let call = 0; call < 3; call += 1) {
      await listMembers(`Bearer ${MEMBERS_TOKEN}`);
    }
    organization.listMembers.mockRejectedValueOnce(
      new ProblemException({
        status: 503,
        code: 'upstream.unavailable',
        details: { service: 'organization-service' },
      }),
    );
    await listMembers(`Bearer ${MEMBERS_TOKEN}`);
    // Not counted: a session, an unknown token, a missing scope and an exhausted rate limit.
    await listMembers(undefined, `__Host-cw_session=${CAMILLE_ORGANIZATION_TOKEN}`);
    await listMembers('Bearer cw_pat_UnknownTokenNumber000000000000000001');
    await listMembers(`Bearer ${TASKS_TOKEN}`);
    credentialCounter.consume.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 3 });
    await listMembers(`Bearer ${MEMBERS_TOKEN}`);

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
    const payload = event?.payload as unknown as Readonly<Record<string, string>>;
    expect(Date.parse(payload.windowEnd ?? '')).toBeGreaterThan(
      Date.parse(payload.windowStart ?? ''),
    );
    expect(JSON.stringify(event)).not.toContain('cw_pat_');
  });
});

describe('API usage metering, off', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    // The default root module of `main.ts`: no NATS variable and no broker anywhere.
    app = await createGatewayApplication(testConfig(), sink());
    fakeCounters(app);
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
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('starts without a broker, serves token calls and keeps no meter', async () => {
    const response = await request(app.getHttpServer())
      .get('/v1/members')
      .set('Authorization', `Bearer ${MEMBERS_TOKEN}`);

    expect(response.status).toBe(200);
    expect(app.get(API_USAGE_METER)).toBeNull();
  });
});
