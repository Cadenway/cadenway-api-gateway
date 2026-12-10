import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  CAMILLE,
  createFakeIdentity,
  identityProblem,
  identityUnavailable,
  type FakeIdentity,
} from '../../../../../../../tests/support/fake-identity.js';
import {
  createRouteApplication,
  type RouteApplication,
} from '../../../../../../../tests/support/route-application.js';
import {
  expectEveryDeclaredStatus,
  runRouteCase,
  type RouteCase,
} from '../../../../../../../tests/support/route-cases.js';
import { routeNotServed } from '../../../../../../problems/upstream-answer.js';

const LIST_PATH = '/v1/me/organization-deletions';
const CANCEL_PATH = '/v1/me/organization-deletions/{deletionId}/cancellation';
const DELETION_ID = '019a7a10-2b3c-7d4e-8f5a-6b7c8d9e0f11';
const CANCEL_URL = `/v1/me/organization-deletions/${DELETION_ID}/cancellation`;
const OWNED_PAGE = {
  items: [
    {
      id: DELETION_ID,
      organizationId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f',
      name: 'Atelier Nord',
      slug: 'atelier-nord',
      deleteAt: '2027-01-01T10:00:00Z',
    },
  ],
  nextCursor: null,
};

/** A problem of organization-service, as its internal HTTP client throws it. */
function organizationProblem(
  status: Parameters<typeof identityProblem>[0],
  code: string,
): ReturnType<typeof identityProblem> {
  return identityProblem(status, code, {}, 'organization-service');
}

const LIST_CASES: readonly RouteCase[] = [
  {
    name: 'GET lists the pending deletions of the user, without a current organization',
    method: 'get',
    path: LIST_PATH,
    url: `${LIST_PATH}?limit=10&cursor=opaque`,
    credential: 'session-without-organization',
    arrange: ({ organization }) =>
      organization.listOwnedOrganizationDeletions.mockResolvedValue(OWNED_PAGE),
    status: 200,
    check: (response, { organization }) => {
      expect(response.body).toEqual(OWNED_PAGE);
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(organization.listOwnedOrganizationDeletions).toHaveBeenCalledWith(CAMILLE.id, {
        cursor: 'opaque',
        limit: 10,
      });
    },
  },
  {
    name: 'GET lists them too for a session that selected an organization',
    method: 'get',
    path: LIST_PATH,
    url: LIST_PATH,
    arrange: ({ organization }) =>
      organization.listOwnedOrganizationDeletions.mockResolvedValue({
        items: [],
        nextCursor: null,
      }),
    status: 200,
    check: (_response, { organization }) => {
      expect(organization.listOwnedOrganizationDeletions).toHaveBeenCalledWith(CAMILLE.id, {
        limit: 50,
      });
    },
  },
  {
    name: 'GET refuses a limit out of range before any call',
    method: 'get',
    path: LIST_PATH,
    url: `${LIST_PATH}?limit=0`,
    status: 400,
    code: 'request.invalid',
    check: (_response, { organization }) => {
      expect(organization.listOwnedOrganizationDeletions).not.toHaveBeenCalled();
    },
  },
  {
    name: 'GET answers 401 without a credential',
    method: 'get',
    path: LIST_PATH,
    url: LIST_PATH,
    credential: 'none',
    status: 401,
    code: 'auth.session-required',
    check: (response) => {
      expect(response.headers['cache-control']).toBe('private, no-store');
    },
  },
  {
    name: 'GET refuses a personal API token',
    method: 'get',
    path: LIST_PATH,
    url: LIST_PATH,
    credential: 'members-token',
    status: 403,
    code: 'auth.api-token-not-accepted',
  },
  {
    name: 'GET answers 429 beyond the quota of the session',
    method: 'get',
    path: LIST_PATH,
    url: LIST_PATH,
    arrange: ({ counter }) =>
      counter.consume.mockResolvedValue({ allowed: false, retryAfterSeconds: 5 }),
    status: 429,
    code: 'rate-limit.exceeded',
  },
  {
    name: 'GET answers 503 upstream.unavailable with Retry-After while organization-service has not enabled the deletion',
    method: 'get',
    path: LIST_PATH,
    url: LIST_PATH,
    arrange: ({ organization }) =>
      organization.listOwnedOrganizationDeletions.mockRejectedValue(
        routeNotServed(
          'organization-service',
          'listOwnedOrganizationDeletionsInternal',
          10,
          undefined,
        ),
      ),
    status: 503,
    code: 'upstream.unavailable',
    check: (response) => {
      expect(response.headers['retry-after']).toBe('10');
    },
  },
  {
    name: 'GET answers 503 upstream.failed for a user.not-found that cannot follow from the request',
    method: 'get',
    path: LIST_PATH,
    url: LIST_PATH,
    arrange: ({ organization }) =>
      organization.listOwnedOrganizationDeletions.mockRejectedValue(
        organizationProblem(404, 'user.not-found'),
      ),
    status: 503,
    code: 'upstream.failed',
    absentHeaders: ['Retry-After'],
  },
];

const CANCEL_CASES: readonly RouteCase[] = [
  {
    name: 'POST cancels the deletion for the user of the session, without a current organization',
    method: 'post',
    path: CANCEL_PATH,
    url: CANCEL_URL,
    credential: 'session-without-organization',
    body: {},
    arrange: ({ organization }) =>
      organization.cancelOrganizationDeletion.mockResolvedValue(undefined),
    status: 204,
    check: (response, { organization, identity }) => {
      expect(organization.cancelOrganizationDeletion).toHaveBeenCalledWith(CAMILLE.id, DELETION_ID);
      expect(identity.getRecentAuthentication).not.toHaveBeenCalled();
      expect(response.headers['cache-control']).toBe('private, no-store');
    },
  },
  {
    name: 'POST refuses a malformed deletion id before any call',
    method: 'post',
    path: CANCEL_PATH,
    url: '/v1/me/organization-deletions/not-a-uuid/cancellation',
    body: {},
    status: 400,
    code: 'request.invalid',
    check: (_response, { organization }) => {
      expect(organization.cancelOrganizationDeletion).not.toHaveBeenCalled();
    },
  },
  {
    name: 'POST refuses a body with members',
    method: 'post',
    path: CANCEL_PATH,
    url: CANCEL_URL,
    body: { reason: 'x' },
    status: 400,
    code: 'request.invalid',
  },
  {
    name: 'POST answers 401 without a credential',
    method: 'post',
    path: CANCEL_PATH,
    url: CANCEL_URL,
    credential: 'none',
    body: {},
    status: 401,
    code: 'auth.session-required',
  },
  {
    name: 'POST refuses a request from another site',
    method: 'post',
    path: CANCEL_PATH,
    url: CANCEL_URL,
    origin: 'https://elsewhere.example',
    body: {},
    status: 403,
    code: 'auth.csrf-rejected',
    check: (_response, { organization }) => {
      expect(organization.cancelOrganizationDeletion).not.toHaveBeenCalled();
    },
  },
  {
    name: 'POST refuses a personal API token',
    method: 'post',
    path: CANCEL_PATH,
    url: CANCEL_URL,
    credential: 'members-token',
    origin: null,
    body: {},
    status: 403,
    code: 'auth.api-token-not-accepted',
  },
  {
    name: 'POST relays 404 organization-deletion.not-found with its English title',
    method: 'post',
    path: CANCEL_PATH,
    url: CANCEL_URL,
    body: {},
    arrange: ({ organization }) =>
      organization.cancelOrganizationDeletion.mockRejectedValue(
        organizationProblem(404, 'organization-deletion.not-found'),
      ),
    status: 404,
    code: 'organization-deletion.not-found',
    check: (response) => {
      expect(response.body).toMatchObject({ title: 'This deletion can no longer be cancelled.' });
    },
  },
  {
    name: 'POST answers 429 beyond the quota of the session',
    method: 'post',
    path: CANCEL_PATH,
    url: CANCEL_URL,
    body: {},
    arrange: ({ counter }) =>
      counter.consume.mockResolvedValue({ allowed: false, retryAfterSeconds: 5 }),
    status: 429,
    code: 'rate-limit.exceeded',
  },
  {
    name: 'POST answers 503 when organization-service cannot answer',
    method: 'post',
    path: CANCEL_PATH,
    url: CANCEL_URL,
    body: {},
    arrange: ({ organization }) =>
      organization.cancelOrganizationDeletion.mockRejectedValue(
        identityUnavailable('unavailable', 'organization-service'),
      ),
    status: 503,
    code: 'upstream.unavailable',
    absentHeaders: ['Retry-After'],
  },
];

const CASES: readonly RouteCase[] = [...LIST_CASES, ...CANCEL_CASES];

describe('routes of /v1/me/organization-deletions', () => {
  let identity: FakeIdentity;
  let application: RouteApplication;

  beforeAll(async () => {
    identity = createFakeIdentity();
    application = await createRouteApplication(identity);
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
