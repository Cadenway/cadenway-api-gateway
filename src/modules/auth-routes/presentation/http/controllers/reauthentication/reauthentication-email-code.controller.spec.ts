import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  CAMILLE_SESSION,
  createFakeIdentity,
  identityProblem,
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

const path = '/v1/auth/reauthentication/email-code';
const delivery = {
  email: 'camille.martin@ateliernord.fr',
  expiresAt: '2026-11-08T13:17:00Z',
  resendAvailableAt: '2026-11-08T13:07:30Z',
};

const cases: readonly RouteCase[] = [
  {
    name: 'sends a code for the verified session and returns its delivery information',
    method: 'post',
    path,
    url: path,
    credential: 'session-without-organization',
    arrange: ({ identity }) =>
      identity.requestReauthenticationEmailCode.mockResolvedValue(delivery),
    status: 202,
    check: (response, { identity, counter }) => {
      expect(response.body).toEqual(delivery);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(identity.requestReauthenticationEmailCode).toHaveBeenCalledWith(
        CAMILLE_SESSION.sessionId,
      );
      expect(counter.consume).toHaveBeenCalledWith(`session:${CAMILLE_SESSION.sessionId}`);
    },
  },
  {
    name: 'relays invalid requests from Identity',
    method: 'post',
    path,
    url: path,
    arrange: ({ identity }) =>
      identity.requestReauthenticationEmailCode.mockRejectedValue(
        identityProblem(400, 'request.invalid'),
      ),
    status: 400,
    code: 'request.invalid',
  },
  {
    name: 'requires a session',
    method: 'post',
    path,
    url: path,
    credential: 'none',
    status: 401,
    code: 'auth.session-required',
  },
  {
    name: 'refuses a personal API token',
    method: 'post',
    path,
    url: path,
    credential: 'members-token',
    status: 403,
    code: 'auth.api-token-not-accepted',
  },
  {
    name: 'refuses another origin',
    method: 'post',
    path,
    url: path,
    origin: 'https://evil.test',
    status: 403,
    code: 'auth.csrf-rejected',
    check: (_response, { identity }) => {
      expect(identity.requestReauthenticationEmailCode).not.toHaveBeenCalled();
    },
  },
  {
    name: 'maps a session ended since introspection',
    method: 'post',
    path,
    url: path,
    arrange: ({ identity }) =>
      identity.requestReauthenticationEmailCode.mockRejectedValue(
        identityProblem(404, 'session.not-found'),
      ),
    status: 401,
    code: 'auth.session-expired',
  },
  {
    name: 'relays the required authentication method',
    method: 'post',
    path,
    url: path,
    arrange: ({ identity }) =>
      identity.requestReauthenticationEmailCode.mockRejectedValue(
        identityProblem(403, 'auth.reauthentication-required', { methods: ['authenticator-app'] }),
      ),
    status: 403,
    code: 'auth.reauthentication-required',
    check: (response) => {
      expect(response.body).toMatchObject({ details: { methods: ['authenticator-app'] } });
    },
  },
  {
    name: 'relays a throttled request with Retry-After',
    method: 'post',
    path,
    url: path,
    arrange: ({ identity }) =>
      identity.requestReauthenticationEmailCode.mockRejectedValue(
        identityProblem(429, 'auth.code-throttled', {
          resendAvailableAt: new Date(Date.now() + 30000).toISOString(),
        }),
      ),
    status: 429,
    code: 'auth.code-throttled',
    check: (response) => {
      expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
    },
  },
  {
    name: 'applies the session rate limit',
    method: 'post',
    path,
    url: path,
    arrange: ({ counter }) =>
      counter.consume.mockResolvedValue({ allowed: false, retryAfterSeconds: 5 }),
    status: 429,
    code: 'rate-limit.exceeded',
  },
  {
    name: 'reports Identity internal authorization failures',
    method: 'post',
    path,
    url: path,
    arrange: ({ identity }) =>
      identity.requestReauthenticationEmailCode.mockRejectedValue(
        identityProblem(403, 'auth.actor-not-allowed'),
      ),
    status: 503,
    code: 'upstream.unauthorized',
  },
];

describe('POST /v1/auth/reauthentication/email-code', () => {
  let identity: FakeIdentity;
  let application: RouteApplication;

  beforeAll(async () => {
    identity = createFakeIdentity();
    application = await createRouteApplication(identity);
  });
  afterEach(() => vi.resetAllMocks());
  afterAll(async () => application.app.close());

  it('exercises every status declared by the operation', () => {
    expectEveryDeclaredStatus(cases);
  });

  it.each(cases.map((routeCase) => [routeCase.name, routeCase] as const))(
    '%s',
    async (_name, routeCase) => {
      await runRouteCase(application, identity, routeCase);
    },
  );
});
