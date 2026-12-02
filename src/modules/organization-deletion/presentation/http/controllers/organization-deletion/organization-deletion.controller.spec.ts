import { afterAll, afterEach, beforeAll, describe, expect, it, vi, type Mock } from 'vitest';

import {
  CAMILLE_ORGANIZATION_SESSION,
  createFakeIdentity,
  identityProblem,
  identityUnavailable,
  type FakeIdentity,
} from '../../../../../../../tests/support/fake-identity.js';
import { taskProblem } from '../../../../../../../tests/support/fake-task.js';
import {
  createRouteApplication,
  type RouteApplication,
} from '../../../../../../../tests/support/route-application.js';
import {
  expectEveryDeclaredStatus,
  runRouteCase,
  type CaseFakes,
  type RouteCase,
} from '../../../../../../../tests/support/route-cases.js';
import { BillingServiceClient } from '../../../../../../clients/billing-service.client.js';
import { routeNotServed } from '../../../../../../problems/upstream-answer.js';

const IMPACT_PATH = '/v1/organization/deletion-impact';
const DELETION_PATH = '/v1/organization/deletion';
const STALE_ORGANIZATION_ID = '019a5f3c-9e1f-7b2a-8c3d-4e5f6a7b8c31';
const RECENT = { authenticatedAt: '2026-11-08T09:56:00Z', expiresAt: '2026-11-08T10:06:00Z' };
const REQUEST = { confirmationName: 'Atelier Nord' };
const KEY = { 'Idempotency-Key': 'deletion-key-1' };
const SCHEDULED = { id: '019a7a10-2b3c-7d4e-8f5a-6b7c8d9e0f11', deleteAt: '2027-01-01T10:00:00Z' };
const PEOPLE = { members: 16, guests: 2 };

/** The fake of the subscription read of billing-service. */
const billing: { readonly getSubscription: Mock<BillingServiceClient['getSubscription']> } = {
  getSubscription: vi.fn(),
};

/** A problem of organization-service, as its internal HTTP client throws it. */
function organizationProblem(
  status: Parameters<typeof identityProblem>[0],
  code: string,
  details: Readonly<Record<string, unknown>> = {},
): ReturnType<typeof identityProblem> {
  return identityProblem(status, code, details, 'organization-service');
}

/** billing-service measures 1.24 GB of attachments. */
function storageMeasured(): void {
  billing.getSubscription.mockResolvedValue({
    plan: 'business',
    seats: { used: 16, limit: 20 },
    guestCount: 2,
    storage: { attachmentBytesUsed: 1_240_000_000, limitBytes: 100_000_000_000 },
  });
}

/** Every service answers the impact of Atelier Nord. */
function impactAnswered({ organization, task }: CaseFakes): void {
  organization.getOrganizationDeletionImpact.mockResolvedValue(PEOPLE);
  task.getOrganizationCounts.mockResolvedValue({ spaces: 6, tasks: 1284 });
  storageMeasured();
}

/** Camille's session has a recent authentication. */
function recentlyAuthenticated({ identity }: CaseFakes): void {
  identity.getRecentAuthentication.mockResolvedValue(RECENT);
}

/** Camille's session authenticated recently and organization-service refuses with a problem. */
function scheduleRefused(
  status: Parameters<typeof identityProblem>[0],
  code: string,
  details: Readonly<Record<string, unknown>> = {},
): (fakes: CaseFakes) => void {
  return (fakes) => {
    recentlyAuthenticated(fakes);
    fakes.organization.scheduleOrganizationDeletion.mockRejectedValue(
      organizationProblem(status, code, details),
    );
  };
}

const IMPACT_CASES: readonly RouteCase[] = [
  {
    name: 'GET composes the impact from the three services, privately',
    method: 'get',
    path: IMPACT_PATH,
    url: IMPACT_PATH,
    arrange: impactAnswered,
    status: 200,
    check: (response, { organization, task }) => {
      expect(response.body).toEqual({
        members: 16,
        guests: 2,
        spaces: 6,
        tasks: 1284,
        storageBytes: 1_240_000_000,
        partial: [],
      });
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(organization.getOrganizationDeletionImpact.mock.invocationCallOrder[0]).toBeLessThan(
        task.getOrganizationCounts.mock.invocationCallOrder[0] ?? 0,
      );
    },
  },
  {
    name: 'GET leaves out the storage and names it when billing-service fails',
    method: 'get',
    path: IMPACT_PATH,
    url: IMPACT_PATH,
    arrange: (fakes) => {
      impactAnswered(fakes);
      billing.getSubscription.mockRejectedValue(identityUnavailable('failed', 'billing-service'));
    },
    status: 200,
    check: (response) => {
      expect(response.body).toEqual({
        members: 16,
        guests: 2,
        spaces: 6,
        tasks: 1284,
        storageBytes: null,
        partial: ['storage'],
      });
    },
  },
  {
    name: 'GET leaves out the content and names it when task-service refuses',
    method: 'get',
    path: IMPACT_PATH,
    url: IMPACT_PATH,
    arrange: (fakes) => {
      impactAnswered(fakes);
      fakes.task.getOrganizationCounts.mockRejectedValue(
        taskProblem(404, 'organization.not-found'),
      );
    },
    status: 200,
    check: (response) => {
      expect(response.body).toMatchObject({ spaces: null, tasks: null, partial: ['content'] });
    },
  },
  {
    name: 'GET refuses a malformed expected organization',
    method: 'get',
    path: IMPACT_PATH,
    url: IMPACT_PATH,
    headers: { 'If-Organization-Match': 'invalid' },
    status: 400,
    code: 'request.invalid',
  },
  {
    name: 'GET answers 401 without a credential',
    method: 'get',
    path: IMPACT_PATH,
    url: IMPACT_PATH,
    credential: 'none',
    status: 401,
    code: 'auth.session-required',
  },
  {
    name: 'GET relays 403 organization.role-forbidden without reading content or storage',
    method: 'get',
    path: IMPACT_PATH,
    url: IMPACT_PATH,
    arrange: ({ organization }) =>
      organization.getOrganizationDeletionImpact.mockRejectedValue(
        organizationProblem(403, 'organization.role-forbidden'),
      ),
    status: 403,
    code: 'organization.role-forbidden',
    check: (_response, { task }) => {
      expect(task.getOrganizationCounts).not.toHaveBeenCalled();
      expect(billing.getSubscription).not.toHaveBeenCalled();
    },
  },
  {
    name: 'GET refuses a personal API token',
    method: 'get',
    path: IMPACT_PATH,
    url: IMPACT_PATH,
    credential: 'members-token',
    status: 403,
    code: 'auth.api-token-not-accepted',
  },
  {
    name: 'GET relays 404 organization.not-found',
    method: 'get',
    path: IMPACT_PATH,
    url: IMPACT_PATH,
    arrange: ({ organization }) =>
      organization.getOrganizationDeletionImpact.mockRejectedValue(
        organizationProblem(404, 'organization.not-found'),
      ),
    status: 404,
    code: 'organization.not-found',
  },
  {
    name: 'GET refuses a stale expected organization',
    method: 'get',
    path: IMPACT_PATH,
    url: IMPACT_PATH,
    headers: { 'If-Organization-Match': STALE_ORGANIZATION_ID },
    status: 412,
    code: 'organization.context-changed',
  },
  {
    name: 'GET answers 429 beyond the quota of the session',
    method: 'get',
    path: IMPACT_PATH,
    url: IMPACT_PATH,
    arrange: ({ counter }) =>
      counter.consume.mockResolvedValue({ allowed: false, retryAfterSeconds: 5 }),
    status: 429,
    code: 'rate-limit.exceeded',
  },
  {
    name: 'GET answers 503 upstream.unavailable with Retry-After while organization-service has not enabled the deletion',
    method: 'get',
    path: IMPACT_PATH,
    url: IMPACT_PATH,
    arrange: ({ organization }) =>
      organization.getOrganizationDeletionImpact.mockRejectedValue(
        routeNotServed(
          'organization-service',
          'getOrganizationDeletionImpactInternal',
          10,
          undefined,
        ),
      ),
    status: 503,
    code: 'upstream.unavailable',
    check: (response, { task }) => {
      expect(response.body).toMatchObject({ details: { service: 'organization-service' } });
      expect(response.headers['retry-after']).toBe('10');
      expect(task.getOrganizationCounts).not.toHaveBeenCalled();
    },
  },
];

const SCHEDULE_CASES: readonly RouteCase[] = [
  {
    name: 'POST checks the recent authentication, then relays the name, key and If-Match and answers 202',
    method: 'post',
    path: DELETION_PATH,
    url: DELETION_PATH,
    body: REQUEST,
    headers: { ...KEY, 'If-Match': '"7"' },
    arrange: (fakes) => {
      recentlyAuthenticated(fakes);
      fakes.organization.scheduleOrganizationDeletion.mockResolvedValue(SCHEDULED);
    },
    status: 202,
    check: (response, { identity, organization }) => {
      expect(response.body).toEqual(SCHEDULED);
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(identity.getRecentAuthentication).toHaveBeenCalledWith(
        CAMILLE_ORGANIZATION_SESSION.sessionId,
      );
      expect(organization.scheduleOrganizationDeletion).toHaveBeenCalledWith(
        REQUEST,
        'deletion-key-1',
        '"7"',
      );
      expect(identity.getRecentAuthentication.mock.invocationCallOrder[0]).toBeLessThan(
        organization.scheduleOrganizationDeletion.mock.invocationCallOrder[0] ?? 0,
      );
    },
  },
  {
    name: 'POST refuses a request without Idempotency-Key once the session is authorized',
    method: 'post',
    path: DELETION_PATH,
    url: DELETION_PATH,
    body: REQUEST,
    arrange: recentlyAuthenticated,
    status: 400,
    code: 'request.invalid',
    check: (response, { identity, organization }) => {
      expect(response.body).toMatchObject({
        details: { issues: [expect.objectContaining({ in: 'header', path: 'Idempotency-Key' })] },
      });
      expect(identity.getRecentAuthentication).toHaveBeenCalledTimes(1);
      expect(organization.scheduleOrganizationDeletion).not.toHaveBeenCalled();
    },
  },
  {
    name: 'POST refuses a body without the confirmation before any call to organization-service',
    method: 'post',
    path: DELETION_PATH,
    url: DELETION_PATH,
    body: {},
    headers: KEY,
    arrange: recentlyAuthenticated,
    status: 400,
    code: 'request.invalid',
    check: (_response, { organization }) => {
      expect(organization.scheduleOrganizationDeletion).not.toHaveBeenCalled();
    },
  },
  {
    name: 'POST answers 401 auth.session-expired to a session that ended since its introspection',
    method: 'post',
    path: DELETION_PATH,
    url: DELETION_PATH,
    body: REQUEST,
    headers: KEY,
    arrange: ({ identity }) =>
      identity.getRecentAuthentication.mockRejectedValue(identityProblem(404, 'session.not-found')),
    status: 401,
    code: 'auth.session-expired',
  },
  {
    name: 'POST refuses an admin with 403 organization.role-forbidden before any recent authentication',
    method: 'post',
    path: DELETION_PATH,
    url: DELETION_PATH,
    body: REQUEST,
    headers: KEY,
    arrange: ({ identity }) =>
      identity.introspect.mockResolvedValue({ ...CAMILLE_ORGANIZATION_SESSION, role: 'admin' }),
    status: 403,
    code: 'organization.role-forbidden',
    check: (_response, { identity, organization }) => {
      expect(identity.getRecentAuthentication).not.toHaveBeenCalled();
      expect(organization.scheduleOrganizationDeletion).not.toHaveBeenCalled();
    },
  },
  {
    name: 'POST answers 403 auth.reauthentication-required without calling organization-service',
    method: 'post',
    path: DELETION_PATH,
    url: DELETION_PATH,
    body: REQUEST,
    headers: KEY,
    arrange: ({ identity }) =>
      identity.getRecentAuthentication.mockRejectedValue(
        identityProblem(403, 'auth.reauthentication-required', { methods: ['password'] }),
      ),
    status: 403,
    code: 'auth.reauthentication-required',
    check: (response, { organization }) => {
      expect(response.body).toMatchObject({
        title: 'Confirmez votre identité pour continuer.',
        details: { methods: ['password'] },
      });
      expect(organization.scheduleOrganizationDeletion).not.toHaveBeenCalled();
    },
  },
  {
    name: 'POST relays 404 organization.not-found',
    method: 'post',
    path: DELETION_PATH,
    url: DELETION_PATH,
    body: REQUEST,
    headers: KEY,
    arrange: scheduleRefused(404, 'organization.not-found'),
    status: 404,
    code: 'organization.not-found',
  },
  {
    name: 'POST relays 409 organization.deletion-scheduled with deleteAt',
    method: 'post',
    path: DELETION_PATH,
    url: DELETION_PATH,
    body: REQUEST,
    headers: KEY,
    arrange: scheduleRefused(409, 'organization.deletion-scheduled', {
      deleteAt: SCHEDULED.deleteAt,
    }),
    status: 409,
    code: 'organization.deletion-scheduled',
    check: (response) => {
      expect(response.body).toMatchObject({
        title: 'La suppression de cette organisation est déjà programmée.',
        details: { deleteAt: SCHEDULED.deleteAt },
      });
    },
  },
  {
    name: 'POST relays 409 organization.deletion-replay-superseded with the deletion',
    method: 'post',
    path: DELETION_PATH,
    url: DELETION_PATH,
    body: REQUEST,
    headers: KEY,
    arrange: scheduleRefused(409, 'organization.deletion-replay-superseded', {
      deletionId: SCHEDULED.id,
    }),
    status: 409,
    code: 'organization.deletion-replay-superseded',
    check: (response) => {
      expect(response.body).toMatchObject({ details: { deletionId: SCHEDULED.id } });
    },
  },
  {
    name: 'POST relays 409 idempotency.request-in-progress',
    method: 'post',
    path: DELETION_PATH,
    url: DELETION_PATH,
    body: REQUEST,
    headers: KEY,
    arrange: scheduleRefused(409, 'idempotency.request-in-progress'),
    status: 409,
    code: 'idempotency.request-in-progress',
  },
  {
    name: 'POST relays 412 request.version-mismatch',
    method: 'post',
    path: DELETION_PATH,
    url: DELETION_PATH,
    body: REQUEST,
    headers: { ...KEY, 'If-Match': '"6"' },
    arrange: scheduleRefused(412, 'request.version-mismatch', { version: 7 }),
    status: 412,
    code: 'request.version-mismatch',
  },
  {
    name: 'POST relays 422 organization.deletion-confirmation-mismatch with its French title',
    method: 'post',
    path: DELETION_PATH,
    url: DELETION_PATH,
    body: { confirmationName: 'Atelier Sud' },
    headers: KEY,
    arrange: scheduleRefused(422, 'organization.deletion-confirmation-mismatch'),
    status: 422,
    code: 'organization.deletion-confirmation-mismatch',
    check: (response) => {
      expect(response.body).toMatchObject({
        title: 'Saisissez le nom exact de l’organisation pour confirmer.',
      });
    },
  },
  {
    name: 'POST relays 422 idempotency.key-reused',
    method: 'post',
    path: DELETION_PATH,
    url: DELETION_PATH,
    body: REQUEST,
    headers: KEY,
    arrange: scheduleRefused(422, 'idempotency.key-reused'),
    status: 422,
    code: 'idempotency.key-reused',
  },
  {
    name: 'POST answers 429 beyond the quota of the session',
    method: 'post',
    path: DELETION_PATH,
    url: DELETION_PATH,
    body: REQUEST,
    headers: KEY,
    arrange: ({ counter }) =>
      counter.consume.mockResolvedValue({ allowed: false, retryAfterSeconds: 5 }),
    status: 429,
    code: 'rate-limit.exceeded',
  },
  {
    name: 'POST answers 503 upstream.unavailable with Retry-After while organization-service has not enabled the deletion',
    method: 'post',
    path: DELETION_PATH,
    url: DELETION_PATH,
    body: REQUEST,
    headers: KEY,
    arrange: (fakes) => {
      recentlyAuthenticated(fakes);
      fakes.organization.scheduleOrganizationDeletion.mockRejectedValue(
        routeNotServed(
          'organization-service',
          'scheduleOrganizationDeletionInternal',
          10,
          undefined,
        ),
      );
    },
    status: 503,
    code: 'upstream.unavailable',
    check: (response) => {
      expect(response.headers['retry-after']).toBe('10');
    },
  },
  {
    name: 'POST answers 503 upstream.failed for a code the route does not declare',
    method: 'post',
    path: DELETION_PATH,
    url: DELETION_PATH,
    body: REQUEST,
    headers: KEY,
    arrange: scheduleRefused(429, 'rate-limit.exceeded'),
    status: 503,
    code: 'upstream.failed',
    absentHeaders: ['Retry-After'],
  },
];

const CASES: readonly RouteCase[] = [...IMPACT_CASES, ...SCHEDULE_CASES];

describe('routes of the deletion of the current organization', () => {
  let identity: FakeIdentity;
  let application: RouteApplication;

  beforeAll(async () => {
    identity = createFakeIdentity();
    application = await createRouteApplication(identity);
    Object.assign(application.app.get(BillingServiceClient), billing);
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  afterAll(async () => {
    await application.app.close();
  });

  it('exercises every status each route declares', () => {
    expectEveryDeclaredStatus(CASES);
  });

  it.each(CASES.map((routeCase: RouteCase) => [routeCase.name, routeCase] as const))(
    '%s',
    async (_name, routeCase) => {
      await runRouteCase(application, identity, routeCase);
    },
  );
});
