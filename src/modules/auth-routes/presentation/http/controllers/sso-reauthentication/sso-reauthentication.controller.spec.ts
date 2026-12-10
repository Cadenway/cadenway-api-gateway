import type request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  CAMILLE_ORGANIZATION_SESSION,
  CAMILLE_ORGANIZATION_TOKEN,
  CAMILLE_SESSION,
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
import { ALLOWED_ORIGIN } from '../../../../../../../tests/support/test-environment.js';

const START = '/v1/auth/reauthentication/sso';
const FINISH = '/v1/auth/reauthentication/sso/finish';
const SESSION_ID = CAMILLE_ORGANIZATION_SESSION.sessionId;
const AUTHORIZATION_URL = 'https://idp.example.test/saml2/sso';
const BINDING = 'example-sso-binding-proof'.repeat(2);
const RECEIPT = 'example-sso-receipt-proof'.repeat(2);
const CODE = '261845';
const RECEIPT_COOKIE = `__Host-cw_federated_receipt=${RECEIPT}`;
const CLEARED_RECEIPT =
  '__Host-cw_federated_receipt=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0';
const SESSION_AND_RECEIPT = { cookie: `${CAMILLE_ORGANIZATION_TOKEN}; ${RECEIPT_COOKIE}` };
const RECENT = { authenticatedAt: '2026-11-09T13:12:00Z', expiresAt: '2026-11-09T13:22:00Z' };
const ATTEMPT_SEQUENCE = 1796900000000;

/** An instant some seconds from now, as identity-service writes it in `details`. */
function inSeconds(seconds: number): string {
  return new Date(Date.now() + seconds * 1000).toISOString();
}

/** A flow identity-service started, expiring beyond the 10-minute cap of its cookie. */
function startedFlow(): { authorizationUrl: string; browserBinding: string; expiresAt: string } {
  return {
    authorizationUrl: AUTHORIZATION_URL,
    browserBinding: BINDING,
    expiresAt: inSeconds(1200),
  };
}

/** Checks the cache policy of both routes, errors included. */
function expectPrivate(response: request.Response): void {
  expect(response.headers['cache-control']).toBe('private, no-store');
}

/** Checks that a start set and cleared no cookie. */
function expectNoCookie(response: request.Response): void {
  expect(response.headers['set-cookie']).toBeUndefined();
}

/** Checks that the finish expired the receipt cookie and set no other one. */
function expectReceiptCleared(response: request.Response): void {
  expect(response.headers['set-cookie']).toEqual([CLEARED_RECEIPT]);
}

/** The cases of `POST /v1/auth/reauthentication/sso`. */
const START_CASES: readonly RouteCase[] = [
  {
    name: 'starts the flow of the session and sets the SAML browser binding',
    method: 'post',
    path: START,
    url: START,
    credential: 'session-without-organization',
    body: { attemptSequence: ATTEMPT_SEQUENCE },
    arrange: ({ identity }) => {
      identity.startSsoReauthentication.mockResolvedValueOnce(startedFlow());
    },
    status: 200,
    check: (response, { identity, counter }) => {
      expect(response.body).toEqual({ authorizationUrl: AUTHORIZATION_URL });
      expectPrivate(response);
      expect(response.headers['set-cookie']).toEqual([
        `__Host-cw_federated_flow=${BINDING}; Path=/; Secure; HttpOnly; SameSite=None; Max-Age=600`,
        CLEARED_RECEIPT,
      ]);
      expect(response.text).not.toContain(BINDING);
      expect(identity.startSsoReauthentication).toHaveBeenCalledExactlyOnceWith(
        CAMILLE_SESSION.sessionId,
        { attemptSequence: ATTEMPT_SEQUENCE },
      );
      expect(counter.consume).toHaveBeenCalledWith(`session:${CAMILLE_SESSION.sessionId}`);
    },
  },
  {
    name: 'starts without order and forwards no attempt sequence for an empty body',
    method: 'post',
    path: START,
    url: START,
    body: {},
    arrange: ({ identity }) => {
      identity.startSsoReauthentication.mockResolvedValueOnce(startedFlow());
    },
    status: 200,
    check: (response, { identity }) => {
      expect(response.body).toEqual({ authorizationUrl: AUTHORIZATION_URL });
      expect(identity.startSsoReauthentication).toHaveBeenCalledExactlyOnceWith(SESSION_ID, {});
    },
  },
  {
    name: 'refuses a member in the empty body before identity-service',
    method: 'post',
    path: START,
    url: START,
    body: { returnUrl: AUTHORIZATION_URL },
    status: 400,
    code: 'request.invalid',
    check: (response, { identity }) => {
      expectPrivate(response);
      expectNoCookie(response);
      expect(identity.startSsoReauthentication).not.toHaveBeenCalled();
    },
  },
  ...[
    { name: 'zero', attemptSequence: 0 },
    { name: 'a string', attemptSequence: String(ATTEMPT_SEQUENCE) },
    { name: 'a fraction', attemptSequence: 1.5 },
    { name: 'beyond the largest safe integer', attemptSequence: 9007199254740992 },
  ].map(({ name, attemptSequence }): RouteCase => ({
    name: `refuses an attempt sequence that is ${name} before identity-service`,
    method: 'post',
    path: START,
    url: START,
    body: { attemptSequence },
    status: 400,
    code: 'request.invalid',
    check: (response, { identity }) => {
      expectPrivate(response);
      expectNoCookie(response);
      expect(identity.startSsoReauthentication).not.toHaveBeenCalled();
    },
  })),
  {
    name: 'refuses a member beside the attempt sequence before identity-service',
    method: 'post',
    path: START,
    url: START,
    body: { attemptSequence: ATTEMPT_SEQUENCE, returnUrl: AUTHORIZATION_URL },
    status: 400,
    code: 'request.invalid',
    check: (response, { identity }) => {
      expectPrivate(response);
      expectNoCookie(response);
      expect(identity.startSsoReauthentication).not.toHaveBeenCalled();
    },
  },
  {
    name: 'answers a malformed JSON body as request.invalid, privately',
    method: 'post',
    path: START,
    url: START,
    headers: { 'Content-Type': 'application/json' },
    body: '{"returnUrl":',
    status: 400,
    code: 'request.invalid',
    check: expectPrivate,
  },
  {
    name: 'answers 401 auth.session-required without a session',
    method: 'post',
    path: START,
    url: START,
    credential: 'none',
    body: {},
    status: 401,
    code: 'auth.session-required',
    check: expectPrivate,
  },
  {
    name: 'answers 404 session.not-found as 401 auth.session-expired',
    method: 'post',
    path: START,
    url: START,
    body: {},
    arrange: ({ identity }) => {
      identity.startSsoReauthentication.mockRejectedValueOnce(
        identityProblem(404, 'session.not-found'),
      );
    },
    status: 401,
    code: 'auth.session-expired',
    check: expectNoCookie,
  },
  {
    name: 'refuses a personal API token',
    method: 'post',
    path: START,
    url: START,
    credential: 'members-token',
    origin: null,
    body: {},
    status: 403,
    code: 'auth.api-token-not-accepted',
    check: (_response, { identity }) => {
      expect(identity.startSsoReauthentication).not.toHaveBeenCalled();
    },
  },
  {
    name: 'refuses another site before the introspection',
    method: 'post',
    path: START,
    url: START,
    origin: 'https://elsewhere.example.test',
    body: {},
    status: 403,
    code: 'auth.csrf-rejected',
    check: (response, { identity }) => {
      expectPrivate(response);
      expect(identity.introspect).not.toHaveBeenCalled();
      expect(identity.startSsoReauthentication).not.toHaveBeenCalled();
    },
  },
  {
    name: 'relays auth.reauthentication-required with the current methods and no cookie',
    method: 'post',
    path: START,
    url: START,
    body: {},
    arrange: ({ identity }) => {
      identity.startSsoReauthentication.mockRejectedValueOnce(
        identityProblem(403, 'auth.reauthentication-required', { methods: ['email-code'] }),
      );
    },
    status: 403,
    code: 'auth.reauthentication-required',
    check: (response) => {
      expect(response.body).toMatchObject({ details: { methods: ['email-code'] } });
      expectPrivate(response);
      expectNoCookie(response);
    },
  },
  {
    name: 'relays auth.sso-reauthentication-failed without touching the federated cookies',
    method: 'post',
    path: START,
    url: START,
    credential: { cookie: `${CAMILLE_ORGANIZATION_TOKEN}; ${RECEIPT_COOKIE}` },
    body: {},
    arrange: ({ identity }) => {
      identity.startSsoReauthentication.mockRejectedValueOnce(
        identityProblem(422, 'auth.sso-reauthentication-failed'),
      );
    },
    status: 422,
    check: (response, { identity }) => {
      expect(response.body).toMatchObject({
        type: 'about:blank',
        status: 422,
        code: 'auth.sso-reauthentication-failed',
      });
      expect(response.body).not.toHaveProperty('details');
      expectPrivate(response);
      expectNoCookie(response);
      expect(identity.startSsoReauthentication).toHaveBeenCalledExactlyOnceWith(SESSION_ID, {});
    },
  },
  {
    name: 'relays auth.sso-reauthentication-superseded without touching the federated cookies',
    method: 'post',
    path: START,
    url: START,
    credential: { cookie: `${CAMILLE_ORGANIZATION_TOKEN}; ${RECEIPT_COOKIE}` },
    body: { attemptSequence: ATTEMPT_SEQUENCE },
    arrange: ({ identity }) => {
      identity.startSsoReauthentication.mockRejectedValueOnce(
        identityProblem(409, 'auth.sso-reauthentication-superseded'),
      );
    },
    status: 409,
    check: (response, { identity }) => {
      expect(response.body).toEqual({
        type: 'about:blank',
        title: 'A newer confirmation with your SSO was started.',
        status: 409,
        code: 'auth.sso-reauthentication-superseded',
      });
      expectPrivate(response);
      expectNoCookie(response);
      expect(identity.startSsoReauthentication).toHaveBeenCalledExactlyOnceWith(SESSION_ID, {
        attemptSequence: ATTEMPT_SEQUENCE,
      });
    },
  },
  {
    name: 'answers 429 beyond the limit of the session',
    method: 'post',
    path: START,
    url: START,
    body: {},
    arrange: ({ counter }) => {
      counter.consume.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 7 });
    },
    status: 429,
    code: 'rate-limit.exceeded',
    check: expectPrivate,
  },
  {
    name: 'answers 503 when identity-service cannot verify the membership, setting no cookie',
    method: 'post',
    path: START,
    url: START,
    body: {},
    arrange: ({ identity }) => {
      identity.startSsoReauthentication.mockRejectedValueOnce(identityUnavailable());
    },
    status: 503,
    code: 'upstream.unavailable',
    check: (response) => {
      expect(response.body).toMatchObject({ details: { service: 'identity-service' } });
      expectPrivate(response);
      expectNoCookie(response);
    },
  },
  {
    name: 'answers a refused internal token as 503 upstream.unauthorized',
    method: 'post',
    path: START,
    url: START,
    body: {},
    arrange: ({ identity }) => {
      identity.startSsoReauthentication.mockRejectedValueOnce(
        identityProblem(403, 'auth.actor-not-allowed'),
      );
    },
    status: 503,
    code: 'upstream.unauthorized',
  },
];

/** The cases of `POST /v1/auth/reauthentication/sso/finish`. */
const FINISH_CASES: readonly RouteCase[] = [
  {
    name: 'redeems the receipt of the cookie with the app code and clears it',
    method: 'post',
    path: FINISH,
    url: FINISH,
    credential: SESSION_AND_RECEIPT,
    body: { code: CODE },
    arrange: ({ identity }) => {
      identity.finishSsoReauthentication.mockResolvedValueOnce(RECENT);
    },
    status: 200,
    check: (response, { identity, counter }) => {
      expect(response.body).toEqual(RECENT);
      expectPrivate(response);
      expectReceiptCleared(response);
      expect(response.text).not.toContain(RECEIPT);
      expect(identity.finishSsoReauthentication).toHaveBeenCalledExactlyOnceWith(SESSION_ID, {
        receipt: RECEIPT,
        code: CODE,
      });
      expect(counter.consume).toHaveBeenCalledWith(`session:${SESSION_ID}`);
    },
  },
  {
    name: 'redeems the receipt without a code for the method sso',
    method: 'post',
    path: FINISH,
    url: FINISH,
    credential: SESSION_AND_RECEIPT,
    body: {},
    arrange: ({ identity }) => {
      identity.finishSsoReauthentication.mockResolvedValueOnce(RECENT);
    },
    status: 200,
    check: (response, { identity }) => {
      expectReceiptCleared(response);
      expect(identity.finishSsoReauthentication).toHaveBeenCalledExactlyOnceWith(SESSION_ID, {
        receipt: RECEIPT,
      });
    },
  },
  {
    name: 'never reads a receipt from the body',
    method: 'post',
    path: FINISH,
    url: FINISH,
    credential: SESSION_AND_RECEIPT,
    body: { receipt: RECEIPT },
    status: 400,
    code: 'request.invalid',
    check: (response, { identity }) => {
      expectReceiptCleared(response);
      expectPrivate(response);
      expect(response.text).not.toContain(RECEIPT);
      expect(identity.finishSsoReauthentication).not.toHaveBeenCalled();
    },
  },
  {
    name: 'refuses a code that is not 6 digits before identity-service',
    method: 'post',
    path: FINISH,
    url: FINISH,
    credential: SESSION_AND_RECEIPT,
    body: { code: '26184' },
    status: 400,
    code: 'request.invalid',
    check: (response, { identity }) => {
      expectReceiptCleared(response);
      expect(identity.finishSsoReauthentication).not.toHaveBeenCalled();
    },
  },
  {
    name: 'clears the receipt when the parser refuses malformed JSON',
    method: 'post',
    path: FINISH,
    url: FINISH,
    credential: SESSION_AND_RECEIPT,
    headers: { 'Content-Type': 'application/json' },
    body: '{"code":',
    status: 400,
    code: 'request.invalid',
    check: (response, { identity }) => {
      expectReceiptCleared(response);
      expectPrivate(response);
      expect(identity.finishSsoReauthentication).not.toHaveBeenCalled();
    },
  },
  {
    name: 'answers 401 without a session and still clears the receipt',
    method: 'post',
    path: FINISH,
    url: FINISH,
    credential: 'none',
    headers: { Cookie: RECEIPT_COOKIE },
    body: {},
    status: 401,
    code: 'auth.session-required',
    check: (response) => {
      expectReceiptCleared(response);
      expectPrivate(response);
    },
  },
  {
    name: 'answers 404 session.not-found as 401 auth.session-expired and clears the receipt',
    method: 'post',
    path: FINISH,
    url: FINISH,
    credential: SESSION_AND_RECEIPT,
    body: {},
    arrange: ({ identity }) => {
      identity.finishSsoReauthentication.mockRejectedValueOnce(
        identityProblem(404, 'session.not-found'),
      );
    },
    status: 401,
    code: 'auth.session-expired',
    check: expectReceiptCleared,
  },
  {
    name: 'refuses another site and still clears the receipt',
    method: 'post',
    path: FINISH,
    url: FINISH,
    credential: SESSION_AND_RECEIPT,
    origin: 'https://elsewhere.example.test',
    body: {},
    status: 403,
    code: 'auth.csrf-rejected',
    check: (response, { identity }) => {
      expectReceiptCleared(response);
      expect(identity.finishSsoReauthentication).not.toHaveBeenCalled();
    },
  },
  {
    name: 'refuses a personal API token',
    method: 'post',
    path: FINISH,
    url: FINISH,
    credential: 'members-token',
    origin: null,
    body: {},
    status: 403,
    code: 'auth.api-token-not-accepted',
    check: expectReceiptCleared,
  },
  {
    name: 'relays auth.reauthentication-required with the current methods',
    method: 'post',
    path: FINISH,
    url: FINISH,
    credential: SESSION_AND_RECEIPT,
    body: {},
    arrange: ({ identity }) => {
      identity.finishSsoReauthentication.mockRejectedValueOnce(
        identityProblem(403, 'auth.reauthentication-required', {
          methods: ['sso-and-authenticator-app'],
        }),
      );
    },
    status: 403,
    code: 'auth.reauthentication-required',
    check: (response) => {
      expect(response.body).toMatchObject({ details: { methods: ['sso-and-authenticator-app'] } });
      expectReceiptCleared(response);
    },
  },
  {
    name: 'relays auth.two-step-not-enabled for a code without an app',
    method: 'post',
    path: FINISH,
    url: FINISH,
    credential: SESSION_AND_RECEIPT,
    body: { code: CODE },
    arrange: ({ identity }) => {
      identity.finishSsoReauthentication.mockRejectedValueOnce(
        identityProblem(409, 'auth.two-step-not-enabled'),
      );
    },
    status: 409,
    code: 'auth.two-step-not-enabled',
    check: expectReceiptCleared,
  },
  {
    name: 'answers auth.sso-reauthentication-expired without a receipt, without calling identity-service',
    method: 'post',
    path: FINISH,
    url: FINISH,
    body: {},
    status: 422,
    check: (response, { identity }) => {
      expect(response.body).toMatchObject({
        type: 'about:blank',
        status: 422,
        code: 'auth.sso-reauthentication-expired',
      });
      expectReceiptCleared(response);
      expectPrivate(response);
      expect(identity.finishSsoReauthentication).not.toHaveBeenCalled();
    },
  },
  ...(['auth.sso-reauthentication-expired', 'auth.sso-reauthentication-failed'] as const).map(
    (code): RouteCase => ({
      name: `relays ${code} without a reason and clears the receipt`,
      method: 'post',
      path: FINISH,
      url: FINISH,
      credential: SESSION_AND_RECEIPT,
      body: {},
      arrange: ({ identity }) => {
        identity.finishSsoReauthentication.mockRejectedValueOnce(identityProblem(422, code));
      },
      status: 422,
      check: (response) => {
        expect(response.body).toMatchObject({ status: 422, code });
        expect(response.body).not.toHaveProperty('details');
        expectReceiptCleared(response);
      },
    }),
  ),
  {
    name: 'relays auth.two-step-code-invalid with the attempts left',
    method: 'post',
    path: FINISH,
    url: FINISH,
    credential: SESSION_AND_RECEIPT,
    body: { code: CODE },
    arrange: ({ identity }) => {
      identity.finishSsoReauthentication.mockRejectedValueOnce(
        identityProblem(422, 'auth.two-step-code-invalid', { remainingAttempts: 4 }),
      );
    },
    status: 422,
    code: 'auth.two-step-code-invalid',
    check: (response) => {
      expect(response.body).toMatchObject({ details: { remainingAttempts: 4 } });
      expectReceiptCleared(response);
    },
  },
  {
    name: 'relays auth.two-step-locked with Retry-After',
    method: 'post',
    path: FINISH,
    url: FINISH,
    credential: SESSION_AND_RECEIPT,
    body: { code: CODE },
    arrange: ({ identity }) => {
      identity.finishSsoReauthentication.mockRejectedValueOnce(
        identityProblem(429, 'auth.two-step-locked', { lockedUntil: inSeconds(900) }),
      );
    },
    status: 429,
    code: 'auth.two-step-locked',
    check: (response) => {
      const retryAfter = Number(response.headers['retry-after']);
      expect(Number.isInteger(retryAfter)).toBe(true);
      expect(retryAfter).toBeGreaterThanOrEqual(1);
      expect(retryAfter).toBeLessThanOrEqual(900);
      expectReceiptCleared(response);
    },
  },
  {
    name: 'answers 429 beyond the limit of the session and still clears the receipt',
    method: 'post',
    path: FINISH,
    url: FINISH,
    credential: SESSION_AND_RECEIPT,
    body: {},
    arrange: ({ counter }) => {
      counter.consume.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 7 });
    },
    status: 429,
    code: 'rate-limit.exceeded',
    check: expectReceiptCleared,
  },
  {
    name: 'answers 503 when identity-service cannot verify the membership',
    method: 'post',
    path: FINISH,
    url: FINISH,
    credential: SESSION_AND_RECEIPT,
    body: {},
    arrange: ({ identity }) => {
      identity.finishSsoReauthentication.mockRejectedValueOnce(identityUnavailable());
    },
    status: 503,
    code: 'upstream.unavailable',
    check: (response) => {
      expectReceiptCleared(response);
      expectPrivate(response);
    },
  },
];

const CASES: readonly RouteCase[] = [...START_CASES, ...FINISH_CASES];

describe('SSO re-authentication routes', () => {
  const identity: FakeIdentity = createFakeIdentity();
  let application: RouteApplication;

  beforeAll(async () => {
    application = await createRouteApplication(identity, undefined, undefined, undefined, {
      FEDERATED_CONTINUATION_URL: `${ALLOWED_ORIGIN}/auth/federated/continue`,
      FEDERATED_REAUTHENTICATION_CONTINUATION_URL: `${ALLOWED_ORIGIN}/auth/reauthentication/continue`,
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  afterAll(async () => {
    await application.app.close();
  });

  it('exercises every status the operations declare', () => {
    expectEveryDeclaredStatus(CASES);
  });

  it.each(CASES.map((routeCase) => [routeCase.name, routeCase] as const))(
    '%s',
    async (_name, routeCase) => {
      await runRouteCase(application, identity, routeCase);
    },
  );

  it('writes neither the binding, the receipt nor the code into the logs', async () => {
    application.logLines.length = 0;
    identity.startSsoReauthentication.mockResolvedValueOnce(startedFlow());
    identity.finishSsoReauthentication
      .mockRejectedValueOnce(
        identityProblem(422, 'auth.two-step-code-invalid', { remainingAttempts: 4 }),
      )
      .mockResolvedValueOnce(RECENT);

    await runRouteCase(application, identity, {
      name: 'start',
      method: 'post',
      path: START,
      url: START,
      body: {},
      status: 200,
    });
    const finish: RouteCase = {
      name: 'finish',
      method: 'post',
      path: FINISH,
      url: FINISH,
      credential: SESSION_AND_RECEIPT,
      body: { code: CODE },
      status: 422,
    };
    await runRouteCase(application, identity, finish);
    await runRouteCase(application, identity, { ...finish, status: 200 });

    const logs = application.logLines.join('\n');
    expect(application.logLines.length).toBeGreaterThan(0);
    for (const secret of [BINDING, RECEIPT, CODE]) {
      expect(logs).not.toContain(secret);
    }
  });
});

describe('SSO re-authentication routes without a re-authentication continuation', () => {
  const identity: FakeIdentity = createFakeIdentity();
  let application: RouteApplication;

  beforeAll(async () => {
    application = await createRouteApplication(identity, undefined, undefined, undefined, {
      FEDERATED_CONTINUATION_URL: `${ALLOWED_ORIGIN}/auth/federated/continue`,
    });
  });

  afterAll(async () => {
    await application.app.close();
  });

  it('answers the start 503 upstream.unavailable before creating a flow', async () => {
    await runRouteCase(application, identity, {
      name: 'start',
      method: 'post',
      path: START,
      url: START,
      body: {},
      status: 503,
      code: 'upstream.unavailable',
      check: (response) => {
        expect(response.body).toMatchObject({ details: { service: 'identity-service' } });
        expectPrivate(response);
        expectNoCookie(response);
        expect(identity.startSsoReauthentication).not.toHaveBeenCalled();
      },
    });
  });
});
