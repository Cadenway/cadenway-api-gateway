import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  createFakeIdentity,
  identityProblem,
  identityUnavailable,
  type FakeIdentity,
} from '../../../../../../../tests/support/fake-identity.js';
import { ATELIER_NORD_LINK } from '../../../../../../../tests/support/fake-organization.js';
import {
  createRouteApplication,
  type RouteApplication,
} from '../../../../../../../tests/support/route-application.js';
import {
  expectEveryDeclaredStatus,
  runRouteCase,
  type RouteCase,
} from '../../../../../../../tests/support/route-cases.js';

const PATH = '/v1/organization/invitation-link';
const REGENERATE_PATH = '/v1/organization/invitation-link/regenerate';
const STALE_ORGANIZATION_ID = '019a5f3c-9e1f-7b2a-8c3d-4e5f6a7b8c31';

/** A problem of organization-service, as its internal HTTP client throws it. */
function organizationProblem(
  status: Parameters<typeof identityProblem>[0],
  code: string,
  details: Readonly<Record<string, unknown>> = {},
): ReturnType<typeof identityProblem> {
  return identityProblem(status, code, details, 'organization-service');
}

const GET_CASES: readonly RouteCase[] = [
  {
    name: 'GET reads the link with its token, privately',
    method: 'get',
    path: PATH,
    url: PATH,
    arrange: ({ organization }) =>
      organization.getInvitationLink.mockResolvedValue(ATELIER_NORD_LINK),
    status: 200,
    check: (response) => {
      expect(response.body).toEqual(ATELIER_NORD_LINK);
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
    name: 'GET relays 403 organization.role-forbidden',
    method: 'get',
    path: PATH,
    url: PATH,
    arrange: ({ organization }) =>
      organization.getInvitationLink.mockRejectedValue(
        organizationProblem(403, 'organization.role-forbidden'),
      ),
    status: 403,
    code: 'organization.role-forbidden',
  },
  {
    name: 'GET answers 404 invitation-link.not-found to a caller who left the organization',
    method: 'get',
    path: PATH,
    url: PATH,
    arrange: ({ organization }) =>
      organization.getInvitationLink.mockRejectedValue(
        organizationProblem(404, 'organization.not-found'),
      ),
    status: 404,
    code: 'invitation-link.not-found',
    check: (response) => {
      expect(response.body).toMatchObject({
        title: 'Ce lien d’invitation ne fonctionne plus : demandez-en un nouveau.',
      });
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
    name: 'GET answers 503 when organization-service cannot answer',
    method: 'get',
    path: PATH,
    url: PATH,
    arrange: ({ organization }) =>
      organization.getInvitationLink.mockRejectedValue(
        identityUnavailable('unavailable', 'organization-service'),
      ),
    status: 503,
    code: 'upstream.unavailable',
  },
];

const CREATE_CASES: readonly RouteCase[] = [
  {
    name: 'POST creates the link with the key unchanged and answers 201 with Location',
    method: 'post',
    path: PATH,
    url: PATH,
    body: { role: 'member', validityDays: 30, allowedEmailDomain: null },
    headers: { 'Idempotency-Key': 'create-key-1' },
    arrange: ({ organization }) =>
      organization.createInvitationLink.mockResolvedValue(ATELIER_NORD_LINK),
    status: 201,
    check: (response, { organization }) => {
      expect(response.body).toEqual(ATELIER_NORD_LINK);
      expect(response.headers.location).toBe('/v1/organization/invitation-link');
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(organization.createInvitationLink).toHaveBeenCalledWith(
        { role: 'member', validityDays: 30, allowedEmailDomain: null },
        'create-key-1',
      );
    },
  },
  {
    name: 'POST refuses a creation without Idempotency-Key before any call',
    method: 'post',
    path: PATH,
    url: PATH,
    body: {},
    status: 400,
    code: 'request.invalid',
    check: (response, { organization }) => {
      expect(response.body).toMatchObject({
        details: { issues: [expect.objectContaining({ in: 'header', path: 'Idempotency-Key' })] },
      });
      expect(organization.createInvitationLink).not.toHaveBeenCalled();
    },
  },
  {
    name: 'POST answers 401 without a credential',
    method: 'post',
    path: PATH,
    url: PATH,
    body: {},
    credential: 'none',
    status: 401,
    code: 'auth.session-required',
  },
  {
    name: 'POST refuses a request from another site before any call',
    method: 'post',
    path: PATH,
    url: PATH,
    body: {},
    headers: { 'Idempotency-Key': 'k' },
    origin: 'https://elsewhere.example',
    status: 403,
    code: 'auth.csrf-rejected',
  },
  {
    name: 'POST relays 404 organization.not-found',
    method: 'post',
    path: PATH,
    url: PATH,
    body: {},
    headers: { 'Idempotency-Key': 'k' },
    arrange: ({ organization }) =>
      organization.createInvitationLink.mockRejectedValue(
        organizationProblem(404, 'organization.not-found'),
      ),
    status: 404,
    code: 'organization.not-found',
  },
  {
    name: 'POST relays 409 invitation-link.replay-superseded with the link it answered',
    method: 'post',
    path: PATH,
    url: PATH,
    body: {},
    headers: { 'Idempotency-Key': 'k' },
    arrange: ({ organization }) =>
      organization.createInvitationLink.mockRejectedValue(
        organizationProblem(409, 'invitation-link.replay-superseded', {
          invitationLinkId: ATELIER_NORD_LINK.id,
        }),
      ),
    status: 409,
    code: 'invitation-link.replay-superseded',
    check: (response) => {
      expect(response.body).toMatchObject({
        title: 'Ce lien d’invitation a été remplacé entre-temps : rechargez la page.',
        details: { invitationLinkId: ATELIER_NORD_LINK.id },
      });
    },
  },
  {
    name: 'POST refuses a stale expected organization',
    method: 'post',
    path: PATH,
    url: PATH,
    body: {},
    headers: { 'Idempotency-Key': 'k', 'If-Organization-Match': STALE_ORGANIZATION_ID },
    status: 412,
    code: 'organization.context-changed',
  },
  {
    name: 'POST relays 422 idempotency.key-reused with the reason phrase',
    method: 'post',
    path: PATH,
    url: PATH,
    body: {},
    headers: { 'Idempotency-Key': 'k' },
    arrange: ({ organization }) =>
      organization.createInvitationLink.mockRejectedValue(
        organizationProblem(422, 'idempotency.key-reused'),
      ),
    status: 422,
    code: 'idempotency.key-reused',
    check: (response) => {
      expect(response.body).toMatchObject({ title: 'Unprocessable Content' });
    },
  },
  {
    name: 'POST answers 429 beyond the quota of the session',
    method: 'post',
    path: PATH,
    url: PATH,
    body: {},
    headers: { 'Idempotency-Key': 'k' },
    arrange: ({ counter }) =>
      counter.consume.mockResolvedValue({ allowed: false, retryAfterSeconds: 5 }),
    status: 429,
    code: 'rate-limit.exceeded',
  },
  {
    name: 'POST answers 503 when organization-service cannot answer',
    method: 'post',
    path: PATH,
    url: PATH,
    body: {},
    headers: { 'Idempotency-Key': 'k' },
    arrange: ({ organization }) =>
      organization.createInvitationLink.mockRejectedValue(
        identityUnavailable('unavailable', 'organization-service'),
      ),
    status: 503,
    code: 'upstream.unavailable',
  },
];

const DISABLE_CASES: readonly RouteCase[] = [
  {
    name: 'DELETE disables the link',
    method: 'delete',
    path: PATH,
    url: PATH,
    arrange: ({ organization }) => organization.disableInvitationLink.mockResolvedValue(undefined),
    status: 204,
    check: (_response, { organization }) => {
      expect(organization.disableInvitationLink).toHaveBeenCalledTimes(1);
    },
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
      organization.disableInvitationLink.mockRejectedValue(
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
      organization.disableInvitationLink.mockRejectedValue(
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
      organization.disableInvitationLink.mockRejectedValue(
        identityUnavailable('unavailable', 'organization-service'),
      ),
    status: 503,
    code: 'upstream.unavailable',
  },
];

const REGENERATE_CASES: readonly RouteCase[] = [
  {
    name: 'POST regenerate gives the link a new token with the key unchanged',
    method: 'post',
    path: REGENERATE_PATH,
    url: REGENERATE_PATH,
    body: {},
    headers: { 'Idempotency-Key': 'regenerate-key' },
    arrange: ({ organization }) =>
      organization.regenerateInvitationLink.mockResolvedValue(ATELIER_NORD_LINK),
    status: 200,
    check: (response, { organization }) => {
      expect(response.body).toEqual(ATELIER_NORD_LINK);
      expect(organization.regenerateInvitationLink).toHaveBeenCalledWith('regenerate-key');
    },
  },
  {
    name: 'POST regenerate refuses a member beyond the empty object',
    method: 'post',
    path: REGENERATE_PATH,
    url: REGENERATE_PATH,
    body: { validityDays: 30 },
    headers: { 'Idempotency-Key': 'k' },
    status: 400,
    code: 'request.invalid',
  },
  {
    name: 'POST regenerate answers 401 without a credential',
    method: 'post',
    path: REGENERATE_PATH,
    url: REGENERATE_PATH,
    body: {},
    credential: 'none',
    status: 401,
    code: 'auth.session-required',
  },
  {
    name: 'POST regenerate refuses a personal API token',
    method: 'post',
    path: REGENERATE_PATH,
    url: REGENERATE_PATH,
    body: {},
    credential: 'members-token',
    status: 403,
    code: 'auth.api-token-not-accepted',
  },
  {
    name: 'POST regenerate relays 404 invitation-link.not-found without a link',
    method: 'post',
    path: REGENERATE_PATH,
    url: REGENERATE_PATH,
    body: {},
    headers: { 'Idempotency-Key': 'k' },
    arrange: ({ organization }) =>
      organization.regenerateInvitationLink.mockRejectedValue(
        organizationProblem(404, 'invitation-link.not-found'),
      ),
    status: 404,
    code: 'invitation-link.not-found',
  },
  {
    name: 'POST regenerate relays 409 idempotency.request-in-progress',
    method: 'post',
    path: REGENERATE_PATH,
    url: REGENERATE_PATH,
    body: {},
    headers: { 'Idempotency-Key': 'k' },
    arrange: ({ organization }) =>
      organization.regenerateInvitationLink.mockRejectedValue(
        organizationProblem(409, 'idempotency.request-in-progress'),
      ),
    status: 409,
    code: 'idempotency.request-in-progress',
  },
  {
    name: 'POST regenerate refuses a stale expected organization',
    method: 'post',
    path: REGENERATE_PATH,
    url: REGENERATE_PATH,
    body: {},
    headers: { 'Idempotency-Key': 'k', 'If-Organization-Match': STALE_ORGANIZATION_ID },
    status: 412,
    code: 'organization.context-changed',
  },
  {
    name: 'POST regenerate relays 422 idempotency.key-reused',
    method: 'post',
    path: REGENERATE_PATH,
    url: REGENERATE_PATH,
    body: {},
    headers: { 'Idempotency-Key': 'k' },
    arrange: ({ organization }) =>
      organization.regenerateInvitationLink.mockRejectedValue(
        organizationProblem(422, 'idempotency.key-reused'),
      ),
    status: 422,
    code: 'idempotency.key-reused',
  },
  {
    name: 'POST regenerate answers 429 beyond the quota of the session',
    method: 'post',
    path: REGENERATE_PATH,
    url: REGENERATE_PATH,
    body: {},
    headers: { 'Idempotency-Key': 'k' },
    arrange: ({ counter }) =>
      counter.consume.mockResolvedValue({ allowed: false, retryAfterSeconds: 5 }),
    status: 429,
    code: 'rate-limit.exceeded',
  },
  {
    name: 'POST regenerate answers 503 for an unexpected client error of organization-service',
    method: 'post',
    path: REGENERATE_PATH,
    url: REGENERATE_PATH,
    body: {},
    headers: { 'Idempotency-Key': 'k' },
    arrange: ({ organization }) =>
      organization.regenerateInvitationLink.mockRejectedValue(
        organizationProblem(409, 'invitation-link.unexpected'),
      ),
    status: 503,
    code: 'upstream.failed',
  },
];

const CASES: readonly RouteCase[] = [
  ...GET_CASES,
  ...CREATE_CASES,
  ...DISABLE_CASES,
  ...REGENERATE_CASES,
];

describe('routes of /v1/organization/invitation-link', () => {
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
