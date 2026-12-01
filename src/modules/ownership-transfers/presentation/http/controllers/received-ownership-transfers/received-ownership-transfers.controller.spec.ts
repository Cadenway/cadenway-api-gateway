import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  CAMILLE,
  CAMILLE_ORGANIZATION_TOKEN,
  createFakeIdentity,
  identityProblem,
  identityUnavailable,
  type FakeIdentity,
} from '../../../../../../../tests/support/fake-identity.js';
import {
  PENDING_TRANSFER,
  RECEIVED_TRANSFERS,
} from '../../../../../../../tests/support/fake-organization.js';
import {
  createRouteApplication,
  type RouteApplication,
} from '../../../../../../../tests/support/route-application.js';
import {
  expectEveryDeclaredStatus,
  runRouteCase,
  type RouteCase,
} from '../../../../../../../tests/support/route-cases.js';
import { ALLOWED_ORIGIN } from '../../../../../../../tests/support/test-environment.js';

const PATH = '/v1/me/ownership-transfers';
const ACCEPT_PATH = '/v1/me/ownership-transfers/{transferId}/accept';
const DECLINE_PATH = '/v1/me/ownership-transfers/{transferId}/decline';
const ACCEPT_URL = `/v1/me/ownership-transfers/${PENDING_TRANSFER.id}/accept`;
const DECLINE_URL = `/v1/me/ownership-transfers/${PENDING_TRANSFER.id}/decline`;
const ACCEPTED = { ...PENDING_TRANSFER, status: 'accepted', answeredAt: '2026-11-09T08:00:00Z' };

/** A problem of organization-service, as its internal HTTP client throws it. */
function organizationProblem(
  status: Parameters<typeof identityProblem>[0],
  code: string,
  details: Readonly<Record<string, unknown>> = {},
): ReturnType<typeof identityProblem> {
  return identityProblem(status, code, details, 'organization-service');
}

const LIST_CASES: readonly RouteCase[] = [
  {
    name: 'GET lists the transfers proposed to the user of the session, without an organization',
    method: 'get',
    path: PATH,
    url: `${PATH}?limit=10&cursor=next`,
    credential: 'session-without-organization',
    arrange: ({ organization }) =>
      organization.listReceivedOwnershipTransfers.mockResolvedValue(RECEIVED_TRANSFERS),
    status: 200,
    check: (response, { organization }) => {
      expect(response.body).toEqual(RECEIVED_TRANSFERS);
      expect(organization.listReceivedOwnershipTransfers).toHaveBeenCalledWith(CAMILLE.id, {
        cursor: 'next',
        limit: 10,
      });
    },
  },
  {
    name: 'GET refuses a page size out of bounds',
    method: 'get',
    path: PATH,
    url: `${PATH}?limit=0`,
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
    name: 'GET refuses a personal API token',
    method: 'get',
    path: PATH,
    url: PATH,
    credential: 'members-token',
    status: 403,
    code: 'auth.api-token-not-accepted',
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
    name: 'GET answers 503 upstream.failed to a path user that is not the actor',
    method: 'get',
    path: PATH,
    url: PATH,
    arrange: ({ organization }) =>
      organization.listReceivedOwnershipTransfers.mockRejectedValue(
        organizationProblem(404, 'user.not-found'),
      ),
    status: 503,
    code: 'upstream.failed',
  },
];

const ACCEPT_CASES: readonly RouteCase[] = [
  {
    name: 'POST accept makes the user of the session the owner',
    method: 'post',
    path: ACCEPT_PATH,
    url: ACCEPT_URL,
    body: {},
    arrange: ({ organization }) => organization.acceptOwnershipTransfer.mockResolvedValue(ACCEPTED),
    status: 200,
    check: (response, { organization }) => {
      expect(response.body).toEqual(ACCEPTED);
      expect(organization.acceptOwnershipTransfer).toHaveBeenCalledWith(
        CAMILLE.id,
        PENDING_TRANSFER.id,
      );
    },
  },
  {
    name: 'POST accept refuses a member beyond the empty object',
    method: 'post',
    path: ACCEPT_PATH,
    url: ACCEPT_URL,
    body: { role: 'owner' },
    status: 400,
    code: 'request.invalid',
  },
  {
    name: 'POST accept answers 401 without a session',
    method: 'post',
    path: ACCEPT_PATH,
    url: ACCEPT_URL,
    body: {},
    credential: 'none',
    status: 401,
    code: 'auth.session-required',
  },
  {
    name: 'POST accept refuses a request from another site',
    method: 'post',
    path: ACCEPT_PATH,
    url: ACCEPT_URL,
    body: {},
    origin: 'https://elsewhere.example',
    status: 403,
    code: 'auth.csrf-rejected',
  },
  {
    name: 'POST accept relays 404 ownership-transfer.not-found',
    method: 'post',
    path: ACCEPT_PATH,
    url: ACCEPT_URL,
    body: {},
    arrange: ({ organization }) =>
      organization.acceptOwnershipTransfer.mockRejectedValue(
        organizationProblem(404, 'ownership-transfer.not-found'),
      ),
    status: 404,
    code: 'ownership-transfer.not-found',
    check: (response) => {
      expect(response.body).toMatchObject({ title: 'Demande de transfert introuvable.' });
    },
  },
  {
    name: 'POST accept relays 409 ownership-transfer.not-pending titled after the status',
    method: 'post',
    path: ACCEPT_PATH,
    url: ACCEPT_URL,
    body: {},
    arrange: ({ organization }) =>
      organization.acceptOwnershipTransfer.mockRejectedValue(
        organizationProblem(409, 'ownership-transfer.not-pending', { status: 'expired' }),
      ),
    status: 409,
    code: 'ownership-transfer.not-pending',
    check: (response) => {
      expect(response.body).toMatchObject({
        title: 'Cette demande de transfert a expiré : demandez au propriétaire de la renouveler.',
        details: { status: 'expired' },
      });
    },
  },
  {
    name: 'POST accept answers 429 beyond the quota of the session',
    method: 'post',
    path: ACCEPT_PATH,
    url: ACCEPT_URL,
    body: {},
    arrange: ({ counter }) =>
      counter.consume.mockResolvedValue({ allowed: false, retryAfterSeconds: 5 }),
    status: 429,
    code: 'rate-limit.exceeded',
  },
  {
    name: 'POST accept answers 503 when organization-service cannot answer',
    method: 'post',
    path: ACCEPT_PATH,
    url: ACCEPT_URL,
    body: {},
    arrange: ({ organization }) =>
      organization.acceptOwnershipTransfer.mockRejectedValue(
        identityUnavailable('timeout', 'organization-service'),
      ),
    status: 503,
    code: 'upstream.timeout',
  },
];

const DECLINE_CASES: readonly RouteCase[] = [
  {
    name: 'POST decline declines the transfer for the user of the session',
    method: 'post',
    path: DECLINE_PATH,
    url: DECLINE_URL,
    body: {},
    arrange: ({ organization }) =>
      organization.declineOwnershipTransfer.mockResolvedValue(undefined),
    status: 204,
    check: (_response, { organization }) => {
      expect(organization.declineOwnershipTransfer).toHaveBeenCalledWith(
        CAMILLE.id,
        PENDING_TRANSFER.id,
      );
    },
  },
  {
    name: 'POST decline refuses a malformed transfer id',
    method: 'post',
    path: DECLINE_PATH,
    url: '/v1/me/ownership-transfers/not-a-uuid/decline',
    body: {},
    status: 400,
    code: 'request.invalid',
  },
  {
    name: 'POST decline answers 401 without a session',
    method: 'post',
    path: DECLINE_PATH,
    url: DECLINE_URL,
    body: {},
    credential: 'none',
    status: 401,
    code: 'auth.session-required',
  },
  {
    name: 'POST decline refuses a personal API token',
    method: 'post',
    path: DECLINE_PATH,
    url: DECLINE_URL,
    body: {},
    credential: 'members-token',
    status: 403,
    code: 'auth.api-token-not-accepted',
  },
  {
    name: 'POST decline relays 404 ownership-transfer.not-found',
    method: 'post',
    path: DECLINE_PATH,
    url: DECLINE_URL,
    body: {},
    arrange: ({ organization }) =>
      organization.declineOwnershipTransfer.mockRejectedValue(
        organizationProblem(404, 'ownership-transfer.not-found'),
      ),
    status: 404,
    code: 'ownership-transfer.not-found',
  },
  {
    name: 'POST decline relays 409 ownership-transfer.not-pending of a cancelled transfer',
    method: 'post',
    path: DECLINE_PATH,
    url: DECLINE_URL,
    body: {},
    arrange: ({ organization }) =>
      organization.declineOwnershipTransfer.mockRejectedValue(
        organizationProblem(409, 'ownership-transfer.not-pending', { status: 'cancelled' }),
      ),
    status: 409,
    code: 'ownership-transfer.not-pending',
    check: (response) => {
      expect(response.body).toMatchObject({ title: 'Cette demande de transfert a été annulée.' });
    },
  },
  {
    name: 'POST decline answers 429 beyond the quota of the session',
    method: 'post',
    path: DECLINE_PATH,
    url: DECLINE_URL,
    body: {},
    arrange: ({ counter }) =>
      counter.consume.mockResolvedValue({ allowed: false, retryAfterSeconds: 5 }),
    status: 429,
    code: 'rate-limit.exceeded',
  },
  {
    name: 'POST decline answers 503 when organization-service cannot answer',
    method: 'post',
    path: DECLINE_PATH,
    url: DECLINE_URL,
    body: {},
    arrange: ({ organization }) =>
      organization.declineOwnershipTransfer.mockRejectedValue(
        identityUnavailable('unavailable', 'organization-service'),
      ),
    status: 503,
    code: 'upstream.unavailable',
  },
];

const CASES: readonly RouteCase[] = [...LIST_CASES, ...ACCEPT_CASES, ...DECLINE_CASES];

describe('routes of /v1/me/ownership-transfers', () => {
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
      const response = await runRouteCase(application, identity, routeCase);

      expect(response.headers['cache-control']).toBe('private, no-store');
    },
  );

  it('keeps a malformed JSON body of an answer private', async () => {
    const response = await request(application.server)
      .post(ACCEPT_URL)
      .set('Cookie', `__Host-cw_session=${CAMILLE_ORGANIZATION_TOKEN}`)
      .set('Origin', ALLOWED_ORIGIN)
      .set('Content-Type', 'application/json')
      .send('{"role":');

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ code: 'request.invalid' });
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(application.organization.acceptOwnershipTransfer).not.toHaveBeenCalled();
  });
});
