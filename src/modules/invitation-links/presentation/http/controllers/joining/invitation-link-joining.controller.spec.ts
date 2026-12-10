import type { MyOrganization } from '@cadenway/contracts/types/internal/organization-service';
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
  ATELIER_NORD_LINK,
  ATELIER_NORD_LINK_PREVIEW,
  MY_ATELIER_NORD,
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

const INSPECTION_PATH = '/v1/invitation-links/inspection';
const ACCEPTANCE_PATH = '/v1/invitation-links/acceptance';
const TOKEN = ATELIER_NORD_LINK.token;
const JOINED: MyOrganization = { ...MY_ATELIER_NORD, role: 'member', memberCount: 19 };

/** A problem of organization-service, as its internal HTTP client throws it. */
function organizationProblem(
  status: Parameters<typeof identityProblem>[0],
  code: string,
  details: Readonly<Record<string, unknown>> = {},
): ReturnType<typeof identityProblem> {
  return identityProblem(status, code, details, 'organization-service');
}

const INSPECTION_CASES: readonly RouteCase[] = [
  {
    name: 'POST inspection reads the organization of a token without a session, uncached',
    method: 'post',
    path: INSPECTION_PATH,
    url: INSPECTION_PATH,
    credential: 'none',
    body: { token: TOKEN },
    arrange: ({ organization }) =>
      organization.inspectInvitationLink.mockResolvedValue(ATELIER_NORD_LINK_PREVIEW),
    status: 200,
    check: (response, { organization, anonymousCounter }) => {
      expect(response.body).toEqual(ATELIER_NORD_LINK_PREVIEW);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(organization.inspectInvitationLink).toHaveBeenCalledWith(TOKEN);
      expect(anonymousCounter.consume).toHaveBeenCalledTimes(1);
    },
  },
  {
    name: 'POST inspection ignores a session that comes along',
    method: 'post',
    path: INSPECTION_PATH,
    url: INSPECTION_PATH,
    credential: { cookie: CAMILLE_ORGANIZATION_TOKEN },
    body: { token: TOKEN },
    arrange: ({ organization }) =>
      organization.inspectInvitationLink.mockResolvedValue(ATELIER_NORD_LINK_PREVIEW),
    status: 200,
    check: (_response, { identity, counter }) => {
      expect(identity.introspect).not.toHaveBeenCalled();
      expect(counter.consume).not.toHaveBeenCalled();
    },
  },
  {
    name: 'POST inspection refuses a body without a token',
    method: 'post',
    path: INSPECTION_PATH,
    url: INSPECTION_PATH,
    credential: 'none',
    body: { link: TOKEN },
    status: 400,
    code: 'request.invalid',
    check: (response, { organization }) => {
      expect(response.headers['cache-control']).toBe('no-store');
      expect(organization.inspectInvitationLink).not.toHaveBeenCalled();
    },
  },
  {
    name: 'POST inspection refuses a request from another site before counting it',
    method: 'post',
    path: INSPECTION_PATH,
    url: INSPECTION_PATH,
    credential: 'none',
    origin: null,
    body: { token: TOKEN },
    status: 403,
    code: 'auth.csrf-rejected',
    check: (_response, { organization, anonymousCounter }) => {
      expect(organization.inspectInvitationLink).not.toHaveBeenCalled();
      expect(anonymousCounter.consume).not.toHaveBeenCalled();
    },
  },
  {
    name: 'POST inspection relays 404 invitation-link.not-found',
    method: 'post',
    path: INSPECTION_PATH,
    url: INSPECTION_PATH,
    credential: 'none',
    body: { token: '' },
    arrange: ({ organization }) =>
      organization.inspectInvitationLink.mockRejectedValue(
        organizationProblem(404, 'invitation-link.not-found'),
      ),
    status: 404,
    code: 'invitation-link.not-found',
  },
  {
    name: 'POST inspection relays 409 invitation-link.expired with its expiry only',
    method: 'post',
    path: INSPECTION_PATH,
    url: INSPECTION_PATH,
    credential: 'none',
    body: { token: TOKEN },
    arrange: ({ organization }) =>
      organization.inspectInvitationLink.mockRejectedValue(
        organizationProblem(409, 'invitation-link.expired', { expiresAt: '2026-11-15T09:30:00Z' }),
      ),
    status: 409,
    code: 'invitation-link.expired',
    check: (response) => {
      expect(response.body).toMatchObject({ details: { expiresAt: '2026-11-15T09:30:00Z' } });
    },
  },
  {
    name: 'POST inspection answers 429 beyond the quota of the client address',
    method: 'post',
    path: INSPECTION_PATH,
    url: INSPECTION_PATH,
    credential: 'none',
    body: { token: TOKEN },
    arrange: ({ anonymousCounter }) =>
      anonymousCounter.consume.mockResolvedValue({ allowed: false, retryAfterSeconds: 7 }),
    status: 429,
    code: 'rate-limit.exceeded',
    check: (response, { organization }) => {
      expect(response.headers['retry-after']).toBe('7');
      expect(organization.inspectInvitationLink).not.toHaveBeenCalled();
    },
  },
  {
    name: 'POST inspection answers 503 when organization-service cannot answer',
    method: 'post',
    path: INSPECTION_PATH,
    url: INSPECTION_PATH,
    credential: 'none',
    body: { token: TOKEN },
    arrange: ({ organization }) =>
      organization.inspectInvitationLink.mockRejectedValue(
        identityUnavailable('unreachable', 'organization-service'),
      ),
    status: 503,
    code: 'upstream.unreachable',
  },
];

const ACCEPTANCE_CASES: readonly RouteCase[] = [
  {
    name: 'POST acceptance joins as the user of the session, without a current organization',
    method: 'post',
    path: ACCEPTANCE_PATH,
    url: ACCEPTANCE_PATH,
    credential: 'session-without-organization',
    body: { token: TOKEN },
    arrange: ({ organization }) => organization.acceptInvitationLink.mockResolvedValue(JOINED),
    status: 200,
    check: (response, { organization }) => {
      expect(response.body).toEqual(JOINED);
      expect(organization.acceptInvitationLink).toHaveBeenCalledWith(CAMILLE.id, TOKEN);
    },
  },
  {
    name: 'POST acceptance refuses an empty body',
    method: 'post',
    path: ACCEPTANCE_PATH,
    url: ACCEPTANCE_PATH,
    body: {},
    status: 400,
    code: 'request.invalid',
  },
  {
    name: 'POST acceptance answers 401 without a session',
    method: 'post',
    path: ACCEPTANCE_PATH,
    url: ACCEPTANCE_PATH,
    credential: 'none',
    body: { token: TOKEN },
    status: 401,
    code: 'auth.session-required',
  },
  {
    name: 'POST acceptance relays 403 invitation-link.email-domain-mismatch with the domain in its title',
    method: 'post',
    path: ACCEPTANCE_PATH,
    url: ACCEPTANCE_PATH,
    body: { token: TOKEN },
    arrange: ({ organization }) =>
      organization.acceptInvitationLink.mockRejectedValue(
        organizationProblem(403, 'invitation-link.email-domain-mismatch', {
          allowedEmailDomain: 'ateliernord.fr',
        }),
      ),
    status: 403,
    code: 'invitation-link.email-domain-mismatch',
    check: (response) => {
      expect(response.body).toMatchObject({
        title: 'This link is restricted to @ateliernord.fr addresses.',
        details: { allowedEmailDomain: 'ateliernord.fr' },
      });
    },
  },
  {
    name: 'POST acceptance relays 404 user.not-synchronized',
    method: 'post',
    path: ACCEPTANCE_PATH,
    url: ACCEPTANCE_PATH,
    body: { token: TOKEN },
    arrange: ({ organization }) =>
      organization.acceptInvitationLink.mockRejectedValue(
        organizationProblem(404, 'user.not-synchronized'),
      ),
    status: 404,
    code: 'user.not-synchronized',
  },
  {
    name: 'POST acceptance relays 409 organization.seat-quota-exceeded',
    method: 'post',
    path: ACCEPTANCE_PATH,
    url: ACCEPTANCE_PATH,
    body: { token: TOKEN },
    arrange: ({ organization }) =>
      organization.acceptInvitationLink.mockRejectedValue(
        organizationProblem(409, 'organization.seat-quota-exceeded'),
      ),
    status: 409,
    code: 'organization.seat-quota-exceeded',
  },
  {
    name: 'POST acceptance answers 429 beyond the quota of the session',
    method: 'post',
    path: ACCEPTANCE_PATH,
    url: ACCEPTANCE_PATH,
    body: { token: TOKEN },
    arrange: ({ counter }) =>
      counter.consume.mockResolvedValue({ allowed: false, retryAfterSeconds: 5 }),
    status: 429,
    code: 'rate-limit.exceeded',
  },
  {
    name: 'POST acceptance answers 503 upstream.failed to a path user that is not the actor',
    method: 'post',
    path: ACCEPTANCE_PATH,
    url: ACCEPTANCE_PATH,
    body: { token: TOKEN },
    arrange: ({ organization }) =>
      organization.acceptInvitationLink.mockRejectedValue(
        organizationProblem(404, 'user.not-found'),
      ),
    status: 503,
    code: 'upstream.failed',
  },
];

const CASES: readonly RouteCase[] = [...INSPECTION_CASES, ...ACCEPTANCE_CASES];

describe('routes of /v1/invitation-links', () => {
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

  it('never writes the token of a link in a log line', async () => {
    application.organization.inspectInvitationLink.mockResolvedValue(ATELIER_NORD_LINK_PREVIEW);
    const [success] = INSPECTION_CASES;
    if (success === undefined) throw new Error('No inspection case.');
    await runRouteCase(application, identity, success);

    expect(application.logLines.join('\n')).not.toContain(TOKEN);
  });
});
