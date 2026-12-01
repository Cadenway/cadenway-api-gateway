import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  CAMILLE_ORGANIZATION_SESSION,
  createFakeIdentity,
  identityProblem,
  identityUnavailable,
  type FakeIdentity,
} from '../../../../../../../tests/support/fake-identity.js';
import { INES, PENDING_TRANSFER } from '../../../../../../../tests/support/fake-organization.js';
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
import { routeNotServed } from '../../../../../../problems/upstream-answer.js';

const PATH = '/v1/organization/ownership-transfer';
const STALE_ORGANIZATION_ID = '019a5f3c-9e1f-7b2a-8c3d-4e5f6a7b8c31';
const RECENT = { authenticatedAt: '2026-11-08T09:56:00Z', expiresAt: '2026-11-08T10:06:00Z' };
const REQUEST = { memberId: INES.id };
const KEY = { 'Idempotency-Key': 'transfer-key-1' };

/** A problem of organization-service, as its internal HTTP client throws it. */
function organizationProblem(
  status: Parameters<typeof identityProblem>[0],
  code: string,
  details: Readonly<Record<string, unknown>> = {},
): ReturnType<typeof identityProblem> {
  return identityProblem(status, code, details, 'organization-service');
}

/** Camille's session has a recent authentication. */
function recentlyAuthenticated({ identity }: CaseFakes): void {
  identity.getRecentAuthentication.mockResolvedValue(RECENT);
}

const GET_CASES: readonly RouteCase[] = [
  {
    name: 'GET reads the pending transfer, privately',
    method: 'get',
    path: PATH,
    url: PATH,
    arrange: ({ organization }) =>
      organization.getOwnershipTransfer.mockResolvedValue(PENDING_TRANSFER),
    status: 200,
    check: (response) => {
      expect(response.body).toEqual(PENDING_TRANSFER);
      expect(response.headers['cache-control']).toBe('private, no-store');
    },
  },
  {
    name: 'GET refuses a malformed expected organization',
    method: 'get',
    path: PATH,
    url: PATH,
    headers: { 'If-Organization-Match': 'invalid' },
    status: 400,
    code: 'request.invalid',
  },
  {
    name: 'GET answers 401 without a credential',
    method: 'get',
    path: PATH,
    url: PATH,
    credential: 'none',
    status: 401,
    code: 'auth.session-required',
  },
  {
    name: 'GET relays 403 organization.role-forbidden to an admin',
    method: 'get',
    path: PATH,
    url: PATH,
    arrange: ({ organization }) =>
      organization.getOwnershipTransfer.mockRejectedValue(
        organizationProblem(403, 'organization.role-forbidden'),
      ),
    status: 403,
    code: 'organization.role-forbidden',
  },
  {
    name: 'GET answers 404 ownership-transfer.not-found titled for the owner',
    method: 'get',
    path: PATH,
    url: PATH,
    arrange: ({ organization }) =>
      organization.getOwnershipTransfer.mockRejectedValue(
        organizationProblem(404, 'ownership-transfer.not-found'),
      ),
    status: 404,
    code: 'ownership-transfer.not-found',
    check: (response) => {
      expect(response.body).toMatchObject({ title: 'Aucun transfert de propriété en attente.' });
    },
  },
  {
    name: 'GET refuses a stale expected organization',
    method: 'get',
    path: PATH,
    url: PATH,
    headers: { 'If-Organization-Match': STALE_ORGANIZATION_ID },
    status: 412,
    code: 'organization.context-changed',
  },
  {
    name: 'GET answers 429 beyond the quota of the session',
    method: 'get',
    path: PATH,
    url: PATH,
    arrange: ({ counter }) =>
      counter.consume.mockResolvedValue({ allowed: false, retryAfterSeconds: 5 }),
    status: 429,
    code: 'rate-limit.exceeded',
  },
  {
    name: 'GET answers 503 upstream.unavailable while organization-service has not enabled transfers',
    method: 'get',
    path: PATH,
    url: PATH,
    arrange: ({ organization }) =>
      organization.getOwnershipTransfer.mockRejectedValue(
        routeNotServed('organization-service', 'getOwnershipTransferInternal', 10, undefined),
      ),
    status: 503,
    code: 'upstream.unavailable',
    check: (response) => {
      expect(response.body).toMatchObject({ details: { service: 'organization-service' } });
    },
  },
];

const POST_CASES: readonly RouteCase[] = [
  {
    name: 'POST checks the recent authentication, then relays the key and If-Match and answers 201',
    method: 'post',
    path: PATH,
    url: PATH,
    body: REQUEST,
    headers: { ...KEY, 'If-Match': '"3"' },
    arrange: (fakes) => {
      recentlyAuthenticated(fakes);
      fakes.organization.requestOwnershipTransfer.mockResolvedValue(PENDING_TRANSFER);
    },
    status: 201,
    check: (response, { identity, organization }) => {
      expect(response.body).toEqual(PENDING_TRANSFER);
      expect(response.headers.location).toBe('/v1/organization/ownership-transfer');
      expect(identity.getRecentAuthentication).toHaveBeenCalledWith(
        CAMILLE_ORGANIZATION_SESSION.sessionId,
      );
      expect(organization.requestOwnershipTransfer).toHaveBeenCalledWith(
        REQUEST,
        'transfer-key-1',
        '"3"',
      );
      expect(identity.getRecentAuthentication.mock.invocationCallOrder[0]).toBeLessThan(
        organization.requestOwnershipTransfer.mock.invocationCallOrder[0] ?? 0,
      );
    },
  },
  {
    name: 'POST refuses a request without Idempotency-Key once the session is authorized',
    method: 'post',
    path: PATH,
    url: PATH,
    body: REQUEST,
    arrange: recentlyAuthenticated,
    status: 400,
    code: 'request.invalid',
    check: (response, { identity, organization }) => {
      expect(response.body).toMatchObject({
        details: { issues: [expect.objectContaining({ in: 'header', path: 'Idempotency-Key' })] },
      });
      expect(identity.getRecentAuthentication).toHaveBeenCalledTimes(1);
      expect(organization.requestOwnershipTransfer).not.toHaveBeenCalled();
    },
  },
  {
    name: 'POST answers 401 auth.session-expired to a session that ended since its introspection',
    method: 'post',
    path: PATH,
    url: PATH,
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
    path: PATH,
    url: PATH,
    body: REQUEST,
    headers: KEY,
    arrange: ({ identity }) =>
      identity.introspect.mockResolvedValue({ ...CAMILLE_ORGANIZATION_SESSION, role: 'admin' }),
    status: 403,
    code: 'organization.role-forbidden',
    check: (_response, { identity, organization }) => {
      expect(identity.getRecentAuthentication).not.toHaveBeenCalled();
      expect(organization.requestOwnershipTransfer).not.toHaveBeenCalled();
    },
  },
  {
    name: 'POST answers 403 auth.reauthentication-required without calling organization-service',
    method: 'post',
    path: PATH,
    url: PATH,
    body: REQUEST,
    headers: KEY,
    arrange: ({ identity }) =>
      identity.getRecentAuthentication.mockRejectedValue(
        identityProblem(403, 'auth.reauthentication-required', {
          methods: ['password', 'authenticator-app'],
        }),
      ),
    status: 403,
    code: 'auth.reauthentication-required',
    check: (response, { organization }) => {
      expect(response.body).toMatchObject({
        title: 'Confirmez votre identité pour continuer.',
        details: { methods: ['password', 'authenticator-app'] },
      });
      expect(organization.requestOwnershipTransfer).not.toHaveBeenCalled();
    },
  },
  {
    name: 'POST relays 404 member.not-found',
    method: 'post',
    path: PATH,
    url: PATH,
    body: REQUEST,
    headers: KEY,
    arrange: (fakes) => {
      recentlyAuthenticated(fakes);
      fakes.organization.requestOwnershipTransfer.mockRejectedValue(
        organizationProblem(404, 'member.not-found'),
      );
    },
    status: 404,
    code: 'member.not-found',
  },
  {
    name: 'POST relays 409 ownership-transfer.replay-superseded with the transfer',
    method: 'post',
    path: PATH,
    url: PATH,
    body: REQUEST,
    headers: KEY,
    arrange: (fakes) => {
      recentlyAuthenticated(fakes);
      fakes.organization.requestOwnershipTransfer.mockRejectedValue(
        organizationProblem(409, 'ownership-transfer.replay-superseded', {
          transferId: PENDING_TRANSFER.id,
        }),
      );
    },
    status: 409,
    code: 'ownership-transfer.replay-superseded',
    check: (response) => {
      expect(response.body).toMatchObject({ details: { transferId: PENDING_TRANSFER.id } });
    },
  },
  {
    name: 'POST relays 412 request.version-mismatch',
    method: 'post',
    path: PATH,
    url: PATH,
    body: REQUEST,
    headers: { ...KEY, 'If-Match': '"2"' },
    arrange: (fakes) => {
      recentlyAuthenticated(fakes);
      fakes.organization.requestOwnershipTransfer.mockRejectedValue(
        organizationProblem(412, 'request.version-mismatch', { version: 3 }),
      );
    },
    status: 412,
    code: 'request.version-mismatch',
  },
  {
    name: 'POST relays 422 ownership-transfer.recipient-ineligible with the role',
    method: 'post',
    path: PATH,
    url: PATH,
    body: REQUEST,
    headers: KEY,
    arrange: (fakes) => {
      recentlyAuthenticated(fakes);
      fakes.organization.requestOwnershipTransfer.mockRejectedValue(
        organizationProblem(422, 'ownership-transfer.recipient-ineligible', { role: 'guest' }),
      );
    },
    status: 422,
    code: 'ownership-transfer.recipient-ineligible',
    check: (response) => {
      expect(response.body).toMatchObject({
        title: 'Seuls un administrateur ou un membre peuvent devenir propriétaire.',
        details: { role: 'guest' },
      });
    },
  },
  {
    name: 'POST answers 429 beyond the quota of the session',
    method: 'post',
    path: PATH,
    url: PATH,
    body: REQUEST,
    headers: KEY,
    arrange: ({ counter }) =>
      counter.consume.mockResolvedValue({ allowed: false, retryAfterSeconds: 5 }),
    status: 429,
    code: 'rate-limit.exceeded',
  },
  {
    name: 'POST answers 503 when identity-service cannot check the recent authentication',
    method: 'post',
    path: PATH,
    url: PATH,
    body: REQUEST,
    headers: KEY,
    arrange: ({ identity }) =>
      identity.getRecentAuthentication.mockRejectedValue(identityUnavailable()),
    status: 503,
    code: 'upstream.unavailable',
    check: (response, { organization }) => {
      expect(response.body).toMatchObject({ details: { service: 'identity-service' } });
      expect(organization.requestOwnershipTransfer).not.toHaveBeenCalled();
    },
  },
];

const DELETE_CASES: readonly RouteCase[] = [
  {
    name: 'DELETE cancels the pending transfer',
    method: 'delete',
    path: PATH,
    url: PATH,
    arrange: ({ organization }) =>
      organization.cancelOwnershipTransfer.mockResolvedValue(undefined),
    status: 204,
  },
  {
    name: 'DELETE refuses a malformed expected organization',
    method: 'delete',
    path: PATH,
    url: PATH,
    headers: { 'If-Organization-Match': 'invalid' },
    status: 400,
    code: 'request.invalid',
  },
  {
    name: 'DELETE answers 401 without a credential',
    method: 'delete',
    path: PATH,
    url: PATH,
    credential: 'none',
    status: 401,
    code: 'auth.session-required',
  },
  {
    name: 'DELETE relays 403 organization.role-forbidden',
    method: 'delete',
    path: PATH,
    url: PATH,
    arrange: ({ organization }) =>
      organization.cancelOwnershipTransfer.mockRejectedValue(
        organizationProblem(403, 'organization.role-forbidden'),
      ),
    status: 403,
    code: 'organization.role-forbidden',
  },
  {
    name: 'DELETE relays 404 organization.not-found',
    method: 'delete',
    path: PATH,
    url: PATH,
    arrange: ({ organization }) =>
      organization.cancelOwnershipTransfer.mockRejectedValue(
        organizationProblem(404, 'organization.not-found'),
      ),
    status: 404,
    code: 'organization.not-found',
  },
  {
    name: 'DELETE refuses a stale expected organization',
    method: 'delete',
    path: PATH,
    url: PATH,
    headers: { 'If-Organization-Match': STALE_ORGANIZATION_ID },
    status: 412,
    code: 'organization.context-changed',
  },
  {
    name: 'DELETE answers 429 beyond the quota of the session',
    method: 'delete',
    path: PATH,
    url: PATH,
    arrange: ({ counter }) =>
      counter.consume.mockResolvedValue({ allowed: false, retryAfterSeconds: 5 }),
    status: 429,
    code: 'rate-limit.exceeded',
  },
  {
    name: 'DELETE answers 503 when organization-service cannot answer',
    method: 'delete',
    path: PATH,
    url: PATH,
    arrange: ({ organization }) =>
      organization.cancelOwnershipTransfer.mockRejectedValue(
        identityUnavailable('unavailable', 'organization-service'),
      ),
    status: 503,
    code: 'upstream.unavailable',
  },
];

const CASES: readonly RouteCase[] = [...GET_CASES, ...POST_CASES, ...DELETE_CASES];

describe('routes of /v1/organization/ownership-transfer', () => {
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
