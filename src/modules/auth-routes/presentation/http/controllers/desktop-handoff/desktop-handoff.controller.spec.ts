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

const APPROVALS = '/v1/auth/desktop/handoffs/approvals';
const SSO_START = '/v1/auth/desktop/handoffs/approvals/sso';
const SSO_FINISH = '/v1/auth/desktop/handoffs/approvals/sso/finish';
const ISSUE = '/v1/auth/desktop/handoffs';
const SESSION_ID = CAMILLE_ORGANIZATION_SESSION.sessionId;
const CHALLENGE = {
  codeChallenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
  codeChallengeMethod: 'S256',
} as const;
const APPROVAL = {
  approvalId: '0f5c6a52-8e1d-4c3b-9a7e-2d4b6f1e9c30',
  expiresAt: '2026-12-11T14:35:00Z',
};
const HANDOFF_CODE = 'SwVximMcG-9I-jL_Bp0SpclsavykF_LwkQg0YIAfiKw';
const PASSWORD = 'atelier-nord-sprint-14';
const APP_CODE = '261845';
const AUTHORIZATION_URL = 'https://idp.example.test/saml2/sso';
const BINDING = 'example-desktop-binding-proof'.repeat(2);
const RECEIPT = 'example-desktop-receipt-proof'.repeat(2);
const RECEIPT_COOKIE = `__Host-cw_federated_receipt=${RECEIPT}`;
const CLEARED_RECEIPT =
  '__Host-cw_federated_receipt=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0';
const SESSION_AND_RECEIPT = { cookie: `${CAMILLE_ORGANIZATION_TOKEN}; ${RECEIPT_COOKIE}` };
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

/** Checks the cache policy of every route, errors included. */
function expectPrivate(response: request.Response): void {
  expect(response.headers['cache-control']).toBe('private, no-store');
}

/** Checks that a route set and cleared no cookie. */
function expectNoCookie(response: request.Response): void {
  expect(response.headers['set-cookie']).toBeUndefined();
}

/** Checks that the SSO finish expired the receipt cookie and set no other one. */
function expectReceiptCleared(response: request.Response): void {
  expect(response.headers['set-cookie']).toEqual([CLEARED_RECEIPT]);
  expectPrivate(response);
}

/** The cases of `POST /v1/auth/desktop/handoffs/approvals`. */
const APPROVAL_CASES: readonly RouteCase[] = [
  {
    name: 'records the approval of the session for the challenge with the password',
    method: 'post',
    path: APPROVALS,
    url: APPROVALS,
    credential: 'session-without-organization',
    body: { ...CHALLENGE, password: PASSWORD },
    arrange: ({ identity }) => {
      identity.approveDesktopHandoff.mockResolvedValueOnce(APPROVAL);
    },
    status: 200,
    check: (response, { identity, counter }) => {
      expect(response.body).toEqual(APPROVAL);
      expectPrivate(response);
      expectNoCookie(response);
      expect(identity.approveDesktopHandoff).toHaveBeenCalledExactlyOnceWith(
        CAMILLE_SESSION.sessionId,
        {
          ...CHALLENGE,
          password: PASSWORD,
        },
      );
      expect(counter.consume).toHaveBeenCalledWith(`session:${CAMILLE_SESSION.sessionId}`);
    },
  },
  {
    name: 'forwards both codes of the account',
    method: 'post',
    path: APPROVALS,
    url: APPROVALS,
    body: { ...CHALLENGE, code: APP_CODE, emailCode: '482913' },
    arrange: ({ identity }) => {
      identity.approveDesktopHandoff.mockResolvedValueOnce(APPROVAL);
    },
    status: 200,
    check: (_response, { identity }) => {
      expect(identity.approveDesktopHandoff).toHaveBeenCalledExactlyOnceWith(SESSION_ID, {
        ...CHALLENGE,
        code: APP_CODE,
        emailCode: '482913',
      });
    },
  },
  {
    name: 'refuses a challenge method other than S256 before identity-service',
    method: 'post',
    path: APPROVALS,
    url: APPROVALS,
    body: { ...CHALLENGE, codeChallengeMethod: 'plain', password: PASSWORD },
    status: 400,
    code: 'request.invalid',
    check: (response, { identity }) => {
      expectPrivate(response);
      expect(identity.approveDesktopHandoff).not.toHaveBeenCalled();
    },
  },
  {
    name: 'answers 401 without a session',
    method: 'post',
    path: APPROVALS,
    url: APPROVALS,
    credential: 'none',
    body: { ...CHALLENGE, password: PASSWORD },
    status: 401,
    code: 'auth.session-required',
    check: expectPrivate,
  },
  {
    name: 'answers 404 session.not-found as 401 auth.session-expired',
    method: 'post',
    path: APPROVALS,
    url: APPROVALS,
    body: { ...CHALLENGE, password: PASSWORD },
    arrange: ({ identity }) => {
      identity.approveDesktopHandoff.mockRejectedValueOnce(
        identityProblem(404, 'session.not-found'),
      );
    },
    status: 401,
    code: 'auth.session-expired',
  },
  {
    name: 'refuses another site before identity-service',
    method: 'post',
    path: APPROVALS,
    url: APPROVALS,
    origin: 'https://elsewhere.example.test',
    body: { ...CHALLENGE, password: PASSWORD },
    status: 403,
    code: 'auth.csrf-rejected',
    check: (response, { identity }) => {
      expectPrivate(response);
      expect(identity.approveDesktopHandoff).not.toHaveBeenCalled();
    },
  },
  {
    name: 'refuses a personal API token',
    method: 'post',
    path: APPROVALS,
    url: APPROVALS,
    credential: 'members-token',
    origin: null,
    body: { ...CHALLENGE, password: PASSWORD },
    status: 403,
    code: 'auth.api-token-not-accepted',
  },
  {
    name: 'relays auth.reauthentication-required of an SSO account with its methods',
    method: 'post',
    path: APPROVALS,
    url: APPROVALS,
    body: { ...CHALLENGE, password: PASSWORD },
    arrange: ({ identity }) => {
      identity.approveDesktopHandoff.mockRejectedValueOnce(
        identityProblem(403, 'auth.reauthentication-required', { methods: ['sso'] }),
      );
    },
    status: 403,
    code: 'auth.reauthentication-required',
    check: (response) => {
      expect(response.body).toMatchObject({ details: { methods: ['sso'] } });
    },
  },
  {
    name: 'relays auth.two-step-not-enabled for a code without an app',
    method: 'post',
    path: APPROVALS,
    url: APPROVALS,
    body: { ...CHALLENGE, code: APP_CODE },
    arrange: ({ identity }) => {
      identity.approveDesktopHandoff.mockRejectedValueOnce(
        identityProblem(409, 'auth.two-step-not-enabled'),
      );
    },
    status: 409,
    code: 'auth.two-step-not-enabled',
  },
  {
    name: 'relays auth.password-incorrect',
    method: 'post',
    path: APPROVALS,
    url: APPROVALS,
    body: { ...CHALLENGE, password: PASSWORD },
    arrange: ({ identity }) => {
      identity.approveDesktopHandoff.mockRejectedValueOnce(
        identityProblem(422, 'auth.password-incorrect'),
      );
    },
    status: 422,
    code: 'auth.password-incorrect',
  },
  {
    name: 'relays auth.account-locked with Retry-After',
    method: 'post',
    path: APPROVALS,
    url: APPROVALS,
    body: { ...CHALLENGE, password: PASSWORD },
    arrange: ({ identity }) => {
      identity.approveDesktopHandoff.mockRejectedValueOnce(
        identityProblem(429, 'auth.account-locked', { lockedUntil: inSeconds(900) }),
      );
    },
    status: 429,
    code: 'auth.account-locked',
    check: (response) => {
      const retryAfter = Number(response.headers['retry-after']);
      expect(retryAfter).toBeGreaterThanOrEqual(1);
      expect(retryAfter).toBeLessThanOrEqual(900);
      expectPrivate(response);
    },
  },
  {
    name: 'answers 503 upstream.unavailable while identity-service does not serve the handoff',
    method: 'post',
    path: APPROVALS,
    url: APPROVALS,
    body: { ...CHALLENGE, password: PASSWORD },
    arrange: ({ identity }) => {
      identity.approveDesktopHandoff.mockRejectedValueOnce(identityUnavailable());
    },
    status: 503,
    code: 'upstream.unavailable',
    check: expectPrivate,
  },
];

/** The cases of `POST /v1/auth/desktop/handoffs/approvals/sso`. */
const SSO_START_CASES: readonly RouteCase[] = [
  {
    name: 'starts the desktop approval flow and sets the SAML browser binding',
    method: 'post',
    path: SSO_START,
    url: SSO_START,
    body: { ...CHALLENGE, attemptSequence: ATTEMPT_SEQUENCE },
    arrange: ({ identity }) => {
      identity.startDesktopHandoffSsoApproval.mockResolvedValueOnce(startedFlow());
    },
    status: 200,
    check: (response, { identity }) => {
      expect(response.body).toEqual({ authorizationUrl: AUTHORIZATION_URL });
      expectPrivate(response);
      expect(response.headers['set-cookie']).toEqual([
        `__Host-cw_federated_flow=${BINDING}; Path=/; Secure; HttpOnly; SameSite=None; Max-Age=600`,
        CLEARED_RECEIPT,
      ]);
      expect(response.text).not.toContain(BINDING);
      expect(identity.startDesktopHandoffSsoApproval).toHaveBeenCalledExactlyOnceWith(SESSION_ID, {
        ...CHALLENGE,
        attemptSequence: ATTEMPT_SEQUENCE,
      });
    },
  },
  {
    name: 'refuses a start without a challenge before identity-service',
    method: 'post',
    path: SSO_START,
    url: SSO_START,
    body: { attemptSequence: ATTEMPT_SEQUENCE },
    status: 400,
    code: 'request.invalid',
    check: (response, { identity }) => {
      expectPrivate(response);
      expectNoCookie(response);
      expect(identity.startDesktopHandoffSsoApproval).not.toHaveBeenCalled();
    },
  },
  {
    name: 'answers 401 without a session',
    method: 'post',
    path: SSO_START,
    url: SSO_START,
    credential: 'none',
    body: CHALLENGE,
    status: 401,
    code: 'auth.session-required',
    check: expectNoCookie,
  },
  {
    name: 'relays auth.reauthentication-required of an account without SSO',
    method: 'post',
    path: SSO_START,
    url: SSO_START,
    body: CHALLENGE,
    arrange: ({ identity }) => {
      identity.startDesktopHandoffSsoApproval.mockRejectedValueOnce(
        identityProblem(403, 'auth.reauthentication-required', { methods: ['password'] }),
      );
    },
    status: 403,
    code: 'auth.reauthentication-required',
    check: expectNoCookie,
  },
  {
    name: 'relays a start superseded by a newer desktop approval flow without a cookie',
    method: 'post',
    path: SSO_START,
    url: SSO_START,
    body: { ...CHALLENGE, attemptSequence: 1 },
    arrange: ({ identity }) => {
      identity.startDesktopHandoffSsoApproval.mockRejectedValueOnce(
        identityProblem(409, 'auth.sso-reauthentication-superseded'),
      );
    },
    status: 409,
    code: 'auth.sso-reauthentication-superseded',
    check: expectNoCookie,
  },
  {
    name: 'relays auth.sso-reauthentication-failed without a cookie',
    method: 'post',
    path: SSO_START,
    url: SSO_START,
    body: CHALLENGE,
    arrange: ({ identity }) => {
      identity.startDesktopHandoffSsoApproval.mockRejectedValueOnce(
        identityProblem(422, 'auth.sso-reauthentication-failed'),
      );
    },
    status: 422,
    code: 'auth.sso-reauthentication-failed',
    check: expectNoCookie,
  },
  {
    name: 'answers 429 beyond the limit of the session',
    method: 'post',
    path: SSO_START,
    url: SSO_START,
    body: CHALLENGE,
    arrange: ({ counter }) => {
      counter.consume.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 7 });
    },
    status: 429,
    code: 'rate-limit.exceeded',
    check: (response, { identity }) => {
      expect(response.headers['retry-after']).toBe('7');
      expectNoCookie(response);
      expect(identity.startDesktopHandoffSsoApproval).not.toHaveBeenCalled();
    },
  },
  {
    name: 'answers 503 when identity-service cannot reach the SAML authority',
    method: 'post',
    path: SSO_START,
    url: SSO_START,
    body: CHALLENGE,
    arrange: ({ identity }) => {
      identity.startDesktopHandoffSsoApproval.mockRejectedValueOnce(identityUnavailable());
    },
    status: 503,
    code: 'upstream.unavailable',
    check: (response) => {
      expectPrivate(response);
      expectNoCookie(response);
    },
  },
];

/** The cases of `POST /v1/auth/desktop/handoffs/approvals/sso/finish`. */
const SSO_FINISH_CASES: readonly RouteCase[] = [
  {
    name: 'redeems the receipt for the session, returns the approval and clears the receipt',
    method: 'post',
    path: SSO_FINISH,
    url: SSO_FINISH,
    credential: SESSION_AND_RECEIPT,
    body: { code: APP_CODE },
    arrange: ({ identity }) => {
      identity.finishDesktopHandoffSsoApproval.mockResolvedValueOnce(APPROVAL);
    },
    status: 200,
    check: (response, { identity }) => {
      expect(response.body).toEqual(APPROVAL);
      expectReceiptCleared(response);
      expect(identity.finishDesktopHandoffSsoApproval).toHaveBeenCalledExactlyOnceWith(SESSION_ID, {
        receipt: RECEIPT,
        code: APP_CODE,
      });
    },
  },
  {
    name: 'clears the receipt when the parser refuses malformed JSON',
    method: 'post',
    path: SSO_FINISH,
    url: SSO_FINISH,
    credential: SESSION_AND_RECEIPT,
    headers: { 'Content-Type': 'application/json' },
    body: '{"code":',
    status: 400,
    code: 'request.invalid',
    check: (response, { identity }) => {
      expectReceiptCleared(response);
      expect(response.headers['access-control-allow-origin']).toBe(ALLOWED_ORIGIN);
      expect(response.headers['access-control-allow-credentials']).toBe('true');
      expect(identity.finishDesktopHandoffSsoApproval).not.toHaveBeenCalled();
    },
  },
  {
    name: 'clears the receipt when the URL-encoded parser refuses an oversized body',
    method: 'post',
    path: SSO_FINISH,
    url: SSO_FINISH,
    credential: SESSION_AND_RECEIPT,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `code=${'1'.repeat(200 * 1024)}`,
    status: 400,
    code: 'request.body-too-large',
    check: (response, { identity }) => {
      expectReceiptCleared(response);
      expect(identity.finishDesktopHandoffSsoApproval).not.toHaveBeenCalled();
    },
  },
  {
    name: 'lets no other site read a parser refusal',
    method: 'post',
    path: SSO_FINISH,
    url: SSO_FINISH,
    credential: SESSION_AND_RECEIPT,
    origin: 'https://elsewhere.example.test',
    headers: { 'Content-Type': 'application/json' },
    body: '{"code":',
    status: 400,
    code: 'request.invalid',
    check: (response) => {
      expectReceiptCleared(response);
      expect(response.headers['access-control-allow-origin']).toBeUndefined();
      expect(response.headers['access-control-allow-credentials']).toBeUndefined();
    },
  },
  {
    name: 'answers 401 without a session and still clears the receipt',
    method: 'post',
    path: SSO_FINISH,
    url: SSO_FINISH,
    credential: 'none',
    headers: { Cookie: RECEIPT_COOKIE },
    body: {},
    status: 401,
    code: 'auth.session-required',
    check: expectReceiptCleared,
  },
  {
    name: 'refuses another site and still clears the receipt',
    method: 'post',
    path: SSO_FINISH,
    url: SSO_FINISH,
    credential: SESSION_AND_RECEIPT,
    origin: 'https://elsewhere.example.test',
    body: {},
    status: 403,
    code: 'auth.csrf-rejected',
    check: (response, { identity }) => {
      expectReceiptCleared(response);
      expect(identity.finishDesktopHandoffSsoApproval).not.toHaveBeenCalled();
    },
  },
  {
    name: 'relays auth.two-step-not-enabled and clears the receipt',
    method: 'post',
    path: SSO_FINISH,
    url: SSO_FINISH,
    credential: SESSION_AND_RECEIPT,
    body: { code: APP_CODE },
    arrange: ({ identity }) => {
      identity.finishDesktopHandoffSsoApproval.mockRejectedValueOnce(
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
    path: SSO_FINISH,
    url: SSO_FINISH,
    body: {},
    status: 422,
    code: 'auth.sso-reauthentication-expired',
    check: (response, { identity }) => {
      expectReceiptCleared(response);
      expect(identity.finishDesktopHandoffSsoApproval).not.toHaveBeenCalled();
    },
  },
  {
    name: 'relays a receipt of another purpose as auth.sso-reauthentication-expired',
    method: 'post',
    path: SSO_FINISH,
    url: SSO_FINISH,
    credential: SESSION_AND_RECEIPT,
    body: {},
    arrange: ({ identity }) => {
      identity.finishDesktopHandoffSsoApproval.mockRejectedValueOnce(
        identityProblem(422, 'auth.sso-reauthentication-expired'),
      );
    },
    status: 422,
    code: 'auth.sso-reauthentication-expired',
    check: expectReceiptCleared,
  },
  {
    name: 'relays auth.two-step-locked with Retry-After and clears the receipt',
    method: 'post',
    path: SSO_FINISH,
    url: SSO_FINISH,
    credential: SESSION_AND_RECEIPT,
    body: { code: APP_CODE },
    arrange: ({ identity }) => {
      identity.finishDesktopHandoffSsoApproval.mockRejectedValueOnce(
        identityProblem(429, 'auth.two-step-locked', { lockedUntil: inSeconds(900) }),
      );
    },
    status: 429,
    code: 'auth.two-step-locked',
    check: (response) => {
      expect(Number(response.headers['retry-after'])).toBeGreaterThanOrEqual(1);
      expectReceiptCleared(response);
    },
  },
  {
    name: 'answers 503 when the membership cannot be verified and clears the receipt',
    method: 'post',
    path: SSO_FINISH,
    url: SSO_FINISH,
    credential: SESSION_AND_RECEIPT,
    body: {},
    arrange: ({ identity }) => {
      identity.finishDesktopHandoffSsoApproval.mockRejectedValueOnce(identityUnavailable());
    },
    status: 503,
    code: 'upstream.unavailable',
    check: expectReceiptCleared,
  },
  {
    name: 'answers auth.reauthentication-required when the account no longer confirms at its SSO',
    method: 'post',
    path: SSO_FINISH,
    url: SSO_FINISH,
    credential: SESSION_AND_RECEIPT,
    body: {},
    arrange: ({ identity }) => {
      identity.finishDesktopHandoffSsoApproval.mockRejectedValueOnce(
        identityProblem(403, 'auth.reauthentication-required', { methods: ['password'] }),
      );
    },
    status: 403,
    code: 'auth.reauthentication-required',
    check: expectReceiptCleared,
  },
];

/** The cases of `POST /v1/auth/desktop/handoffs`. */
const ISSUE_CASES: readonly RouteCase[] = [
  {
    name: 'issues a code with the approval and answers it once, privately',
    method: 'post',
    path: ISSUE,
    url: ISSUE,
    body: { ...CHALLENGE, approvalId: APPROVAL.approvalId },
    arrange: ({ identity }) => {
      identity.issueDesktopHandoff.mockResolvedValueOnce({
        code: HANDOFF_CODE,
        expiresAt: '2026-12-11T14:32:00Z',
      });
    },
    status: 200,
    check: (response, { identity }) => {
      expect(response.body).toEqual({ code: HANDOFF_CODE, expiresAt: '2026-12-11T14:32:00Z' });
      expectPrivate(response);
      expectNoCookie(response);
      expect(identity.issueDesktopHandoff).toHaveBeenCalledExactlyOnceWith(SESSION_ID, {
        ...CHALLENGE,
        approvalId: APPROVAL.approvalId,
      });
    },
  },
  {
    name: 'refuses an approval id that is not a UUID before identity-service',
    method: 'post',
    path: ISSUE,
    url: ISSUE,
    body: { ...CHALLENGE, approvalId: 'latest' },
    status: 400,
    code: 'request.invalid',
    check: (_response, { identity }) => {
      expect(identity.issueDesktopHandoff).not.toHaveBeenCalled();
    },
  },
  {
    name: 'answers 401 without a session',
    method: 'post',
    path: ISSUE,
    url: ISSUE,
    credential: 'none',
    body: CHALLENGE,
    status: 401,
    code: 'auth.session-required',
  },
  {
    name: 'relays auth.reauthentication-required without an approval, with the methods',
    method: 'post',
    path: ISSUE,
    url: ISSUE,
    body: CHALLENGE,
    arrange: ({ identity }) => {
      identity.issueDesktopHandoff.mockRejectedValueOnce(
        identityProblem(403, 'auth.reauthentication-required', { methods: ['authenticator-app'] }),
      );
    },
    status: 403,
    code: 'auth.reauthentication-required',
    check: (response) => {
      expect(response.body).toMatchObject({ details: { methods: ['authenticator-app'] } });
      expectPrivate(response);
    },
  },
  {
    name: 'refuses a personal API token',
    method: 'post',
    path: ISSUE,
    url: ISSUE,
    credential: 'members-token',
    origin: null,
    body: CHALLENGE,
    status: 403,
    code: 'auth.api-token-not-accepted',
  },
  {
    name: 'answers 429 beyond the limit of the session',
    method: 'post',
    path: ISSUE,
    url: ISSUE,
    body: CHALLENGE,
    arrange: ({ counter }) => {
      counter.consume.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 7 });
    },
    status: 429,
    code: 'rate-limit.exceeded',
  },
  {
    name: 'answers an unknown outcome 503 upstream.timeout and never retries',
    method: 'post',
    path: ISSUE,
    url: ISSUE,
    body: { ...CHALLENGE, approvalId: APPROVAL.approvalId },
    arrange: ({ identity }) => {
      identity.issueDesktopHandoff.mockRejectedValueOnce(identityUnavailable('timeout'));
    },
    status: 503,
    code: 'upstream.timeout',
    check: (response, { identity }) => {
      expectPrivate(response);
      expect(identity.issueDesktopHandoff).toHaveBeenCalledOnce();
    },
  },
];

const CASES: readonly RouteCase[] = [
  ...APPROVAL_CASES,
  ...SSO_START_CASES,
  ...SSO_FINISH_CASES,
  ...ISSUE_CASES,
];

describe('desktop handoff routes of the browser session', () => {
  const identity: FakeIdentity = createFakeIdentity();
  let application: RouteApplication;

  beforeAll(async () => {
    application = await createRouteApplication(identity, undefined, undefined, undefined, {
      FEDERATED_CONTINUATION_URL: `${ALLOWED_ORIGIN}/auth/federated/continue`,
      FEDERATED_DESKTOP_APPROVAL_CONTINUATION_URL: `${ALLOWED_ORIGIN}/auth/desktop/approve/continue`,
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

  it('writes neither the password, the codes, the receipt nor the handoff code into the logs', async () => {
    application.logLines.length = 0;
    identity.approveDesktopHandoff.mockRejectedValueOnce(
      identityProblem(422, 'auth.password-incorrect'),
    );
    identity.finishDesktopHandoffSsoApproval.mockResolvedValueOnce(APPROVAL);
    identity.issueDesktopHandoff.mockResolvedValueOnce({
      code: HANDOFF_CODE,
      expiresAt: '2026-12-11T14:32:00Z',
    });

    await runRouteCase(application, identity, {
      name: 'approval',
      method: 'post',
      path: APPROVALS,
      url: APPROVALS,
      body: { ...CHALLENGE, password: PASSWORD },
      status: 422,
    });
    await runRouteCase(application, identity, {
      name: 'finish',
      method: 'post',
      path: SSO_FINISH,
      url: SSO_FINISH,
      credential: SESSION_AND_RECEIPT,
      body: { code: APP_CODE },
      status: 200,
    });
    await runRouteCase(application, identity, {
      name: 'issue',
      method: 'post',
      path: ISSUE,
      url: ISSUE,
      body: { ...CHALLENGE, approvalId: APPROVAL.approvalId },
      status: 200,
    });

    const logs = application.logLines.join('\n');
    expect(application.logLines.length).toBeGreaterThan(0);
    for (const secret of [PASSWORD, APP_CODE, RECEIPT, HANDOFF_CODE]) {
      expect(logs).not.toContain(secret);
    }
  });
});

describe('desktop handoff routes without a desktop approval continuation', () => {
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

  it('answers the SSO start 503 upstream.unavailable before creating a flow', async () => {
    await runRouteCase(application, identity, {
      name: 'start',
      method: 'post',
      path: SSO_START,
      url: SSO_START,
      body: CHALLENGE,
      status: 503,
      code: 'upstream.unavailable',
      check: (response) => {
        expect(response.body).toMatchObject({ details: { service: 'identity-service' } });
        expectPrivate(response);
        expectNoCookie(response);
        expect(identity.startDesktopHandoffSsoApproval).not.toHaveBeenCalled();
      },
    });
  });

  it('still records an approval by proof', async () => {
    identity.approveDesktopHandoff.mockResolvedValueOnce(APPROVAL);
    await runRouteCase(application, identity, {
      name: 'approval',
      method: 'post',
      path: APPROVALS,
      url: APPROVALS,
      body: { ...CHALLENGE, password: PASSWORD },
      status: 200,
      check: (response) => {
        expect(response.body).toEqual(APPROVAL);
      },
    });
  });
});
