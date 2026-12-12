import type request from 'supertest';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';

import { CountDesktopHandoffRedemption } from '../../../../../rate-limit/public/addresses/count-desktop-handoff-redemption.js';
import {
  CAMILLE,
  CAMILLE_ORGANIZATION_TOKEN,
  createFakeIdentity,
  identityProblem,
  identityUnavailable,
  type FakeIdentity,
} from '../../../../../../../tests/support/fake-identity.js';
import {
  createRouteApplication,
  type RouteApplication,
} from '../../../../../../../tests/support/route-application.js';
import { ALLOWED_ORIGIN } from '../../../../../../../tests/support/test-environment.js';
import {
  expectEveryDeclaredStatus,
  runRouteCase,
  type RouteCase,
} from '../../../../../../../tests/support/route-cases.js';

const REDEMPTION = '/v1/auth/desktop/handoffs/redemption';
const NOW = new Date('2026-12-11T14:31:00Z');
const CODE = 'SwVximMcG-9I-jL_Bp0SpclsavykF_LwkQg0YIAfiKw';
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const TOKEN = 'new-desktop-session-token-0123456789';
const DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0.0.0 CadenwayDesktop/1.0.0';
const BODY = { code: CODE, codeVerifier: VERIFIER };
const SESSION = {
  id: '019b0c6e-3f2a-7d18-9c4b-6a1e2f3d4c50',
  expiresAt: '2027-01-10T14:31:00Z',
  persistent: true as const,
};

/** The redemption counter of the application, admitting every request until a case says not. */
let count: MockInstance<CountDesktopHandoffRedemption['execute']>;

/** Checks the cache policy of the route, errors included. */
function expectPrivate(response: request.Response): void {
  expect(response.headers['cache-control']).toBe('private, no-store');
}

/** Checks that the redemption set no cookie. */
function expectNoCookie(response: request.Response): void {
  expect(response.headers['set-cookie']).toBeUndefined();
  expectPrivate(response);
}

/** The cases of `POST /v1/auth/desktop/handoffs/redemption`. */
const CASES: readonly RouteCase[] = [
  {
    name: 'opens the desktop session with the session cookie until its end, forwarding the client',
    method: 'post',
    path: REDEMPTION,
    url: REDEMPTION,
    credential: 'none',
    headers: { 'User-Agent': DESKTOP },
    body: BODY,
    arrange: ({ identity }) => {
      identity.redeemDesktopHandoff.mockResolvedValueOnce({
        token: TOKEN,
        session: SESSION,
        user: CAMILLE,
      });
    },
    status: 200,
    check: (response, { identity, anonymousCounter }) => {
      expect(response.body).toMatchObject({
        user: { id: CAMILLE.id, email: CAMILLE.email },
        session: { id: SESSION.id, expiresAt: SESSION.expiresAt },
      });
      expect(response.body).not.toHaveProperty('session.persistent');
      expect(response.text).not.toContain(TOKEN);
      expect(response.headers['set-cookie']).toEqual([
        `__Host-cw_session=${TOKEN}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=2592000`,
      ]);
      expectPrivate(response);
      expect(identity.redeemDesktopHandoff).toHaveBeenCalledExactlyOnceWith({
        code: CODE,
        codeVerifier: VERIFIER,
        client: { ipAddress: expect.any(String) as string, userAgent: DESKTOP },
      });
      expect(count).toHaveBeenCalledOnce();
      expect(anonymousCounter.consume).not.toHaveBeenCalled();
    },
  },
  {
    name: 'ignores the session cookie of the window, which it never introspects',
    method: 'post',
    path: REDEMPTION,
    url: REDEMPTION,
    credential: { cookie: CAMILLE_ORGANIZATION_TOKEN },
    body: BODY,
    arrange: ({ identity }) => {
      identity.redeemDesktopHandoff.mockResolvedValueOnce({
        token: TOKEN,
        session: SESSION,
        user: CAMILLE,
      });
    },
    status: 200,
    check: (_response, { identity }) => {
      expect(identity.introspect).not.toHaveBeenCalled();
    },
  },
  {
    name: 'refuses a verifier shorter than 43 characters before identity-service',
    method: 'post',
    path: REDEMPTION,
    url: REDEMPTION,
    credential: 'none',
    body: { code: CODE, codeVerifier: 'too-short' },
    status: 400,
    code: 'request.invalid',
    check: (response, { identity }) => {
      expectNoCookie(response);
      expect(identity.redeemDesktopHandoff).not.toHaveBeenCalled();
    },
  },
  {
    name: 'answers malformed JSON as request.invalid, readable by the web application',
    method: 'post',
    path: REDEMPTION,
    url: REDEMPTION,
    credential: 'none',
    headers: { 'Content-Type': 'application/json' },
    body: '{"code":',
    status: 400,
    code: 'request.invalid',
    check: (response, { identity }) => {
      expectNoCookie(response);
      expect(response.headers['access-control-allow-origin']).toBe(ALLOWED_ORIGIN);
      expect(response.headers['access-control-allow-credentials']).toBe('true');
      expect(count).not.toHaveBeenCalled();
      expect(identity.redeemDesktopHandoff).not.toHaveBeenCalled();
    },
  },
  {
    name: 'refuses a member outside the contract before identity-service',
    method: 'post',
    path: REDEMPTION,
    url: REDEMPTION,
    credential: 'none',
    body: { ...BODY, client: { ipAddress: '203.0.113.7' } },
    status: 400,
    code: 'request.invalid',
    check: (_response, { identity }) => {
      expect(identity.redeemDesktopHandoff).not.toHaveBeenCalled();
    },
  },
  {
    name: 'refuses another site before counting or calling identity-service',
    method: 'post',
    path: REDEMPTION,
    url: REDEMPTION,
    credential: 'none',
    origin: 'https://elsewhere.example.test',
    body: BODY,
    status: 403,
    code: 'auth.csrf-rejected',
    check: (response, { identity }) => {
      expectNoCookie(response);
      expect(count).not.toHaveBeenCalled();
      expect(identity.redeemDesktopHandoff).not.toHaveBeenCalled();
    },
  },
  {
    name: 'refuses a request without an Origin',
    method: 'post',
    path: REDEMPTION,
    url: REDEMPTION,
    credential: 'none',
    origin: null,
    body: BODY,
    status: 403,
    code: 'auth.csrf-rejected',
    check: (_response, { identity }) => {
      expect(identity.redeemDesktopHandoff).not.toHaveBeenCalled();
    },
  },
  {
    name: 'answers the one refusal of a code that cannot open a session, without a reason',
    method: 'post',
    path: REDEMPTION,
    url: REDEMPTION,
    credential: 'none',
    body: BODY,
    arrange: ({ identity }) => {
      identity.redeemDesktopHandoff.mockRejectedValueOnce(
        identityProblem(422, 'auth.desktop-handoff-refused'),
      );
    },
    status: 422,
    code: 'auth.desktop-handoff-refused',
    check: (response) => {
      expect(response.body).toMatchObject({
        title: 'This sign-in link no longer works: sign in again from the desktop application.',
      });
      expect(response.body).not.toHaveProperty('details');
      expectNoCookie(response);
    },
  },
  {
    name: 'answers 429 with Retry-After beyond 10 redemptions a minute, before identity-service',
    method: 'post',
    path: REDEMPTION,
    url: REDEMPTION,
    credential: 'none',
    body: BODY,
    arrange: () => {
      count.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 42 });
    },
    status: 429,
    code: 'rate-limit.exceeded',
    check: (response, { identity }) => {
      expect(response.headers['retry-after']).toBe('42');
      expectNoCookie(response);
      expect(identity.redeemDesktopHandoff).not.toHaveBeenCalled();
    },
  },
  {
    name: 'answers a lost answer 503 upstream.timeout and never retries the code',
    method: 'post',
    path: REDEMPTION,
    url: REDEMPTION,
    credential: 'none',
    body: BODY,
    arrange: ({ identity }) => {
      identity.redeemDesktopHandoff.mockRejectedValueOnce(identityUnavailable('timeout'));
    },
    status: 503,
    code: 'upstream.timeout',
    check: (response, { identity }) => {
      expectNoCookie(response);
      expect(identity.redeemDesktopHandoff).toHaveBeenCalledOnce();
    },
  },
  {
    name: 'relays 503 organization.unavailable of a membership that cannot be verified',
    method: 'post',
    path: REDEMPTION,
    url: REDEMPTION,
    credential: 'none',
    body: BODY,
    arrange: ({ identity }) => {
      identity.redeemDesktopHandoff.mockRejectedValueOnce(
        identityProblem(503, 'organization.unavailable'),
      );
    },
    status: 503,
    code: 'organization.unavailable',
    check: (response, { identity }) => {
      expectNoCookie(response);
      expect(identity.redeemDesktopHandoff).toHaveBeenCalledOnce();
    },
  },
  {
    name: 'answers an internal 400 as 503 upstream.failed',
    method: 'post',
    path: REDEMPTION,
    url: REDEMPTION,
    credential: 'none',
    body: BODY,
    arrange: ({ identity }) => {
      identity.redeemDesktopHandoff.mockRejectedValueOnce(identityProblem(400, 'request.invalid'));
    },
    status: 503,
    code: 'upstream.failed',
    check: expectNoCookie,
  },
  {
    name: 'answers 503 upstream.unavailable while identity-service does not serve the handoff',
    method: 'post',
    path: REDEMPTION,
    url: REDEMPTION,
    credential: 'none',
    body: BODY,
    arrange: ({ identity }) => {
      identity.redeemDesktopHandoff.mockRejectedValueOnce(identityUnavailable());
    },
    status: 503,
    code: 'upstream.unavailable',
    check: (response, { identity }) => {
      expect(response.headers['retry-after']).toBeUndefined();
      expectNoCookie(response);
      expect(identity.redeemDesktopHandoff).toHaveBeenCalledOnce();
    },
  },
];

describe('the desktop handoff redemption', () => {
  const identity: FakeIdentity = createFakeIdentity();
  let application: RouteApplication;

  beforeAll(async () => {
    application = await createRouteApplication(identity);
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    count = vi
      .spyOn(application.app.get(CountDesktopHandoffRedemption), 'execute')
      .mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  afterAll(async () => {
    await application.app.close();
  });

  it('exercises every status the operation declares', () => {
    expectEveryDeclaredStatus(CASES);
  });

  it.each(CASES.map((routeCase) => [routeCase.name, routeCase] as const))(
    '%s',
    async (_name, routeCase) => {
      await runRouteCase(application, identity, routeCase);
    },
  );

  it('writes neither the code, the verifier nor the session token into the logs', async () => {
    application.logLines.length = 0;
    identity.redeemDesktopHandoff
      .mockRejectedValueOnce(identityProblem(422, 'auth.desktop-handoff-refused'))
      .mockResolvedValueOnce({ token: TOKEN, session: SESSION, user: CAMILLE });
    const redemption: RouteCase = {
      name: 'redemption',
      method: 'post',
      path: REDEMPTION,
      url: REDEMPTION,
      credential: 'none',
      body: BODY,
      status: 422,
    };

    await runRouteCase(application, identity, redemption);
    await runRouteCase(application, identity, { ...redemption, status: 200 });

    const logs = application.logLines.join('\n');
    expect(application.logLines.length).toBeGreaterThan(0);
    for (const secret of [CODE, VERIFIER, TOKEN]) {
      expect(logs).not.toContain(secret);
    }
  });
});
