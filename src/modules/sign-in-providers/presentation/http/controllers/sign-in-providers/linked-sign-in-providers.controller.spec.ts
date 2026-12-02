import type {
  LinkedSignInProvider,
  LinkedSignInProviders,
} from '@cadenway/contracts/types/internal/identity-service';
import type request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  CAMILLE,
  CAMILLE_ORGANIZATION_SESSION,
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
import {
  expectEveryDeclaredStatus,
  runRouteCase,
  type RouteCase,
} from '../../../../../../../tests/support/route-cases.js';
import { ALLOWED_ORIGIN } from '../../../../../../../tests/support/test-environment.js';
import { routeNotServed } from '../../../../../../problems/upstream-answer.js';

const BASE = '/v1/me/sign-in-providers';
const LINKING = `${BASE}/linking`;
const FINISH = `${BASE}/linking/finish`;
const UNLINK_PATH = `${BASE}/{provider}`;
const LINK_CONTINUATION = `${ALLOWED_ORIGIN}/account/security/sign-in-providers/continue`;
const SESSION_ID = CAMILLE_ORGANIZATION_SESSION.sessionId;
const BROWSER = 'Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0';
const CLIENT = { ipAddress: '127.0.0.1', userAgent: BROWSER };
const AUTHORIZATION_URL = 'https://github.com/login/oauth/authorize';
const BINDING = 'example-link-binding-proof'.repeat(2);
const RECEIPT = 'example-link-receipt-proof'.repeat(2);
const RECEIPT_COOKIE = `__Host-cw_federated_receipt=${RECEIPT}`;
const CLEARED_RECEIPT =
  '__Host-cw_federated_receipt=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0';
const SESSION_AND_RECEIPT = { cookie: `${CAMILLE_ORGANIZATION_TOKEN}; ${RECEIPT_COOKIE}` };
const GITHUB_LINK: LinkedSignInProvider = {
  provider: 'github',
  accountLabel: '@cmartin',
  enabled: true,
  linkedAt: '2026-11-09T13:24:00Z',
  lastUsedAt: null,
};
const LINKED: LinkedSignInProviders = {
  items: [
    {
      provider: 'google',
      accountLabel: CAMILLE.email,
      enabled: true,
      linkedAt: '2026-03-03T10:30:00Z',
      lastUsedAt: '2026-11-06T08:15:00Z',
    },
    { ...GITHUB_LINK, enabled: false, lastUsedAt: '2026-11-09T07:42:00Z' },
  ],
  hasPassword: true,
};

/** Arranges the fake rate limit of the sessions to refuse the request. */
const sessionLimited: RouteCase['arrange'] = ({ counter }) => {
  counter.consume.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 7 });
};

/** Checks the cache policy of the link start and finish, errors included. */
function expectPrivate(response: request.Response): void {
  expect(response.headers['cache-control']).toBe('private, no-store');
}

/** Checks the cache policy of the other routes of the tag, errors included. */
function expectNoStore(response: request.Response): void {
  expect(response.headers['cache-control']).toBe('no-store');
}

/** Checks that the finish expired the receipt cookie and set no other one. */
function expectReceiptCleared(response: request.Response): void {
  expect(response.headers['set-cookie']).toEqual([CLEARED_RECEIPT]);
}

/** The cases of `GET /v1/me/sign-in-providers`. */
const LIST_CASES: readonly RouteCase[] = [
  {
    name: 'lists the links of the account for the user of the session, without an organization',
    method: 'get',
    path: BASE,
    url: BASE,
    arrange: ({ identity }) => {
      identity.listLinkedSignInProviders.mockResolvedValueOnce(LINKED);
    },
    status: 200,
    check: (response, { identity }) => {
      expect(response.body).toEqual(LINKED);
      expectNoStore(response);
      expect(identity.listLinkedSignInProviders).toHaveBeenCalledExactlyOnceWith(CAMILLE.id);
      expect(identity.introspect).toHaveBeenLastCalledWith(CAMILLE_ORGANIZATION_TOKEN, false);
    },
  },
  {
    name: 'answers 401 auth.session-required without a session',
    method: 'get',
    path: BASE,
    url: BASE,
    credential: 'none',
    status: 401,
    code: 'auth.session-required',
    check: expectNoStore,
  },
  {
    name: 'answers 401 auth.session-expired when the account can no longer be read',
    method: 'get',
    path: BASE,
    url: BASE,
    arrange: ({ identity }) => {
      identity.listLinkedSignInProviders.mockRejectedValueOnce(
        identityProblem(404, 'user.not-found'),
      );
    },
    status: 401,
    code: 'auth.session-expired',
  },
  {
    name: 'refuses a personal API token',
    method: 'get',
    path: BASE,
    url: BASE,
    credential: 'members-token',
    status: 403,
    code: 'auth.api-token-not-accepted',
  },
  {
    name: 'answers 429 beyond the limit of the session',
    method: 'get',
    path: BASE,
    url: BASE,
    arrange: sessionLimited,
    status: 429,
    code: 'rate-limit.exceeded',
  },
  {
    name: 'answers 503 while identity-service does not serve the route',
    method: 'get',
    path: BASE,
    url: BASE,
    arrange: ({ identity }) => {
      identity.listLinkedSignInProviders.mockRejectedValueOnce(
        routeNotServed('identity-service', 'listLinkedSignInProvidersInternal', 30, undefined),
      );
    },
    status: 503,
    code: 'upstream.unavailable',
    check: (response) => {
      expect(response.headers['retry-after']).toBe('30');
    },
  },
];

/** The cases of `POST /v1/me/sign-in-providers/linking`. */
const START_CASES: readonly RouteCase[] = [
  {
    name: 'starts a link flow for the session and confines the binding to the flow cookie',
    method: 'post',
    path: LINKING,
    url: LINKING,
    body: { provider: 'github' },
    arrange: ({ identity }) => {
      identity.startSignInProviderLink.mockResolvedValueOnce({
        authorizationUrl: AUTHORIZATION_URL,
        browserBinding: BINDING,
        expiresAt: new Date(Date.now() + 1_200_000).toISOString(),
      });
    },
    status: 200,
    check: (response, { identity }) => {
      expect(response.body).toEqual({ authorizationUrl: AUTHORIZATION_URL });
      expectPrivate(response);
      expect(response.headers['set-cookie']).toEqual([
        `__Host-cw_federated_flow=${BINDING}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600`,
        CLEARED_RECEIPT,
      ]);
      expect(identity.startSignInProviderLink).toHaveBeenCalledExactlyOnceWith(CAMILLE.id, {
        sessionId: SESSION_ID,
        provider: 'github',
      });
      expect(identity.introspect).toHaveBeenLastCalledWith(CAMILLE_ORGANIZATION_TOKEN, false);
    },
  },
  {
    name: 'refuses an unknown provider or member before identity-service',
    method: 'post',
    path: LINKING,
    url: LINKING,
    body: { provider: 'saml', returnUrl: AUTHORIZATION_URL },
    status: 400,
    code: 'request.invalid',
    check: (response, { identity }) => {
      expectPrivate(response);
      expect(identity.startSignInProviderLink).not.toHaveBeenCalled();
    },
  },
  {
    name: 'answers a malformed JSON body as request.invalid, privately',
    method: 'post',
    path: LINKING,
    url: LINKING,
    headers: { 'Content-Type': 'application/json' },
    body: '{"provider":',
    status: 400,
    code: 'request.invalid',
    check: expectPrivate,
  },
  {
    name: 'answers 401 auth.session-required without a session',
    method: 'post',
    path: LINKING,
    url: LINKING,
    credential: 'none',
    body: { provider: 'github' },
    status: 401,
    code: 'auth.session-required',
    check: expectPrivate,
  },
  {
    name: 'refuses another site before introspection',
    method: 'post',
    path: LINKING,
    url: LINKING,
    origin: 'https://elsewhere.example.test',
    body: { provider: 'github' },
    status: 403,
    code: 'auth.csrf-rejected',
    check: (response, { identity }) => {
      expect(identity.startSignInProviderLink).not.toHaveBeenCalled();
    },
  },
  {
    name: 'relays auth.reauthentication-required with its methods and French title',
    method: 'post',
    path: LINKING,
    url: LINKING,
    body: { provider: 'github' },
    arrange: ({ identity }) => {
      identity.startSignInProviderLink.mockRejectedValueOnce(
        identityProblem(403, 'auth.reauthentication-required', { methods: ['password'] }),
      );
    },
    status: 403,
    check: (response) => {
      expect(response.body).toEqual({
        type: 'about:blank',
        title: 'Confirmez votre identité pour continuer.',
        status: 403,
        code: 'auth.reauthentication-required',
        details: { methods: ['password'] },
      });
      expect(response.headers['set-cookie']).toBeUndefined();
    },
  },
  {
    name: 'relays auth.provider-not-enabled with its provider and French title',
    method: 'post',
    path: LINKING,
    url: LINKING,
    body: { provider: 'microsoft' },
    arrange: ({ identity }) => {
      identity.startSignInProviderLink.mockRejectedValueOnce(
        identityProblem(409, 'auth.provider-not-enabled', { provider: 'microsoft' }),
      );
    },
    status: 409,
    check: (response) => {
      expect(response.body).toEqual({
        type: 'about:blank',
        title: 'Ce fournisseur de connexion n’est pas disponible.',
        status: 409,
        code: 'auth.provider-not-enabled',
        details: { provider: 'microsoft' },
      });
    },
  },
  {
    name: 'relays auth.provider-already-linked',
    method: 'post',
    path: LINKING,
    url: LINKING,
    body: { provider: 'github' },
    arrange: ({ identity }) => {
      identity.startSignInProviderLink.mockRejectedValueOnce(
        identityProblem(409, 'auth.provider-already-linked', { provider: 'github' }),
      );
    },
    status: 409,
    code: 'auth.provider-already-linked',
  },
  {
    name: 'answers 429 beyond the limit of the session',
    method: 'post',
    path: LINKING,
    url: LINKING,
    body: { provider: 'github' },
    arrange: sessionLimited,
    status: 429,
    code: 'rate-limit.exceeded',
  },
  {
    name: 'answers 503 while identity-service does not serve the route, setting no cookie',
    method: 'post',
    path: LINKING,
    url: LINKING,
    body: { provider: 'github' },
    arrange: ({ identity }) => {
      identity.startSignInProviderLink.mockRejectedValueOnce(
        routeNotServed('identity-service', 'startSignInProviderLinkInternal', 30, undefined),
      );
    },
    status: 503,
    code: 'upstream.unavailable',
    check: (response) => {
      expect(response.headers['set-cookie']).toBeUndefined();
      expectPrivate(response);
    },
  },
];

/** The cases of `POST /v1/me/sign-in-providers/linking/finish`. */
const FINISH_CASES: readonly RouteCase[] = [
  {
    name: 'links the provider with the receipt of the cookie and clears it',
    method: 'post',
    path: FINISH,
    url: FINISH,
    credential: SESSION_AND_RECEIPT,
    headers: { 'User-Agent': BROWSER },
    body: {},
    arrange: ({ identity }) => {
      identity.finishSignInProviderLink.mockResolvedValueOnce(GITHUB_LINK);
    },
    status: 201,
    check: (response, { identity }) => {
      expect(response.body).toEqual(GITHUB_LINK);
      expect(response.headers.location).toBe(`${BASE}/github`);
      expectPrivate(response);
      expectReceiptCleared(response);
      expect(response.text).not.toContain(RECEIPT);
      expect(identity.finishSignInProviderLink).toHaveBeenCalledExactlyOnceWith(CAMILLE.id, {
        sessionId: SESSION_ID,
        receipt: RECEIPT,
        client: CLIENT,
      });
      expect(identity.introspect).toHaveBeenLastCalledWith(CAMILLE_ORGANIZATION_TOKEN, false);
    },
  },
  {
    name: 'requires the empty object and never reads a receipt from the body',
    method: 'post',
    path: FINISH,
    url: FINISH,
    body: { receipt: RECEIPT },
    status: 400,
    code: 'request.invalid',
    check: (response, { identity }) => {
      expectReceiptCleared(response);
      expect(response.text).not.toContain(RECEIPT);
      expect(identity.finishSignInProviderLink).not.toHaveBeenCalled();
    },
  },
  {
    name: 'clears the receipt when the parser refuses malformed JSON',
    method: 'post',
    path: FINISH,
    url: FINISH,
    credential: SESSION_AND_RECEIPT,
    headers: { 'Content-Type': 'application/json' },
    body: '{"receipt":',
    status: 400,
    code: 'request.invalid',
    check: (response, { identity }) => {
      expectReceiptCleared(response);
      expectPrivate(response);
      expect(response.text).not.toContain(RECEIPT);
      expect(identity.finishSignInProviderLink).not.toHaveBeenCalled();
    },
  },
  {
    name: 'clears the receipt when the parser refuses a body over the size limit',
    method: 'post',
    path: FINISH,
    url: FINISH,
    credential: SESSION_AND_RECEIPT,
    body: { padding: 'x'.repeat(1_100_000) },
    status: 400,
    code: 'request.body-too-large',
    check: (response, { identity }) => {
      expectReceiptCleared(response);
      expectPrivate(response);
      expect(identity.finishSignInProviderLink).not.toHaveBeenCalled();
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
      expect(identity.finishSignInProviderLink).not.toHaveBeenCalled();
    },
  },
  {
    name: 'answers auth.provider-link-expired without a receipt, without calling identity-service',
    method: 'post',
    path: FINISH,
    url: FINISH,
    body: {},
    status: 422,
    check: (response, { identity }) => {
      expect(response.body).toEqual({
        type: 'about:blank',
        title: 'L’association a expiré : recommencez.',
        status: 422,
        code: 'auth.provider-link-expired',
      });
      expectReceiptCleared(response);
      expect(identity.finishSignInProviderLink).not.toHaveBeenCalled();
    },
  },
  {
    name: 'relays auth.provider-link-cancelled with its provider and French title',
    method: 'post',
    path: FINISH,
    url: FINISH,
    credential: SESSION_AND_RECEIPT,
    body: {},
    arrange: ({ identity }) => {
      identity.finishSignInProviderLink.mockRejectedValueOnce(
        identityProblem(422, 'auth.provider-link-cancelled', { provider: 'github' }),
      );
    },
    status: 422,
    check: (response) => {
      expect(response.body).toEqual({
        type: 'about:blank',
        title: 'L’association a été annulée.',
        status: 422,
        code: 'auth.provider-link-cancelled',
        details: { provider: 'github' },
      });
      expectReceiptCleared(response);
    },
  },
  {
    name: 'relays auth.provider-link-failed',
    method: 'post',
    path: FINISH,
    url: FINISH,
    credential: SESSION_AND_RECEIPT,
    body: {},
    arrange: ({ identity }) => {
      identity.finishSignInProviderLink.mockRejectedValueOnce(
        identityProblem(422, 'auth.provider-link-failed', { provider: 'github' }),
      );
    },
    status: 422,
    code: 'auth.provider-link-failed',
  },
  {
    name: 'relays auth.provider-account-linked-elsewhere without naming the other account',
    method: 'post',
    path: FINISH,
    url: FINISH,
    credential: SESSION_AND_RECEIPT,
    body: {},
    arrange: ({ identity }) => {
      identity.finishSignInProviderLink.mockRejectedValueOnce(
        identityProblem(409, 'auth.provider-account-linked-elsewhere', { provider: 'github' }),
      );
    },
    status: 409,
    check: (response) => {
      expect(response.body).toEqual({
        type: 'about:blank',
        title: 'Ce compte est déjà associé à un autre compte Cadenway.',
        status: 409,
        code: 'auth.provider-account-linked-elsewhere',
        details: { provider: 'github' },
      });
      expectReceiptCleared(response);
    },
  },
  {
    name: 'answers 401 auth.session-expired when the session ended after its introspection',
    method: 'post',
    path: FINISH,
    url: FINISH,
    credential: SESSION_AND_RECEIPT,
    body: {},
    arrange: ({ identity }) => {
      identity.finishSignInProviderLink.mockRejectedValueOnce(
        identityProblem(404, 'session.not-found'),
      );
    },
    status: 401,
    code: 'auth.session-expired',
    check: expectReceiptCleared,
  },
  {
    name: 'answers 429 beyond the limit of the session and clears the receipt',
    method: 'post',
    path: FINISH,
    url: FINISH,
    credential: SESSION_AND_RECEIPT,
    body: {},
    arrange: sessionLimited,
    status: 429,
    code: 'rate-limit.exceeded',
    check: expectReceiptCleared,
  },
  {
    name: 'answers 503 while identity-service does not serve the route and clears the receipt',
    method: 'post',
    path: FINISH,
    url: FINISH,
    credential: SESSION_AND_RECEIPT,
    body: {},
    arrange: ({ identity }) => {
      identity.finishSignInProviderLink.mockRejectedValueOnce(
        routeNotServed('identity-service', 'finishSignInProviderLinkInternal', 30, undefined),
      );
    },
    status: 503,
    code: 'upstream.unavailable',
    check: (response) => {
      expectReceiptCleared(response);
      expect(response.text).not.toContain(RECEIPT);
    },
  },
];

/** The cases of `DELETE /v1/me/sign-in-providers/{provider}`. */
const UNLINK_CASES: readonly RouteCase[] = [
  {
    name: 'removes the link for the session and the browser',
    method: 'delete',
    path: UNLINK_PATH,
    url: `${BASE}/github`,
    headers: { 'User-Agent': BROWSER },
    arrange: ({ identity }) => {
      identity.unlinkSignInProvider.mockResolvedValueOnce(undefined);
    },
    status: 204,
    check: (response, { identity }) => {
      expectNoStore(response);
      expect(identity.unlinkSignInProvider).toHaveBeenCalledExactlyOnceWith(CAMILLE.id, 'github', {
        sessionId: SESSION_ID,
        client: CLIENT,
      });
      expect(identity.introspect).toHaveBeenLastCalledWith(CAMILLE_ORGANIZATION_TOKEN, false);
    },
  },
  {
    name: 'refuses the company SSO or an unknown provider in the path',
    method: 'delete',
    path: UNLINK_PATH,
    url: `${BASE}/saml`,
    status: 400,
    code: 'request.invalid',
    check: (response, { identity }) => {
      expect(identity.unlinkSignInProvider).not.toHaveBeenCalled();
    },
  },
  {
    name: 'answers 401 auth.session-required without a session',
    method: 'delete',
    path: UNLINK_PATH,
    url: `${BASE}/github`,
    credential: 'none',
    status: 401,
    code: 'auth.session-required',
  },
  {
    name: 'relays auth.reauthentication-required',
    method: 'delete',
    path: UNLINK_PATH,
    url: `${BASE}/github`,
    arrange: ({ identity }) => {
      identity.unlinkSignInProvider.mockRejectedValueOnce(
        identityProblem(403, 'auth.reauthentication-required', {
          methods: ['authenticator-app'],
        }),
      );
    },
    status: 403,
    code: 'auth.reauthentication-required',
    check: (response) => {
      expect(response.body).toMatchObject({ details: { methods: ['authenticator-app'] } });
    },
  },
  {
    name: 'relays sign-in-provider.not-found with its French title',
    method: 'delete',
    path: UNLINK_PATH,
    url: `${BASE}/gitlab`,
    arrange: ({ identity }) => {
      identity.unlinkSignInProvider.mockRejectedValueOnce(
        identityProblem(404, 'sign-in-provider.not-found'),
      );
    },
    status: 404,
    check: (response) => {
      expect(response.body).toEqual({
        type: 'about:blank',
        title: 'Ce fournisseur n’est pas associé à votre compte.',
        status: 404,
        code: 'sign-in-provider.not-found',
      });
    },
  },
  {
    name: 'relays auth.last-sign-in-method with its provider and French title',
    method: 'delete',
    path: UNLINK_PATH,
    url: `${BASE}/google`,
    arrange: ({ identity }) => {
      identity.unlinkSignInProvider.mockRejectedValueOnce(
        identityProblem(409, 'auth.last-sign-in-method', { provider: 'google' }),
      );
    },
    status: 409,
    check: (response) => {
      expect(response.body).toEqual({
        type: 'about:blank',
        title: 'Gardez au moins une méthode : mot de passe ou fournisseur associé.',
        status: 409,
        code: 'auth.last-sign-in-method',
        details: { provider: 'google' },
      });
    },
  },
  {
    name: 'answers 429 beyond the limit of the session',
    method: 'delete',
    path: UNLINK_PATH,
    url: `${BASE}/github`,
    arrange: sessionLimited,
    status: 429,
    code: 'rate-limit.exceeded',
  },
  {
    name: 'fails closed when the membership cannot be verified',
    method: 'delete',
    path: UNLINK_PATH,
    url: `${BASE}/github`,
    arrange: ({ identity }) => {
      identity.unlinkSignInProvider.mockRejectedValueOnce(identityUnavailable());
    },
    status: 503,
    code: 'upstream.unavailable',
    check: (response) => {
      expect(response.body).toMatchObject({ details: { service: 'identity-service' } });
    },
  },
];

const CASES: readonly RouteCase[] = [
  ...LIST_CASES,
  ...START_CASES,
  ...FINISH_CASES,
  ...UNLINK_CASES,
];

describe('sign-in provider routes', () => {
  const identity: FakeIdentity = createFakeIdentity();
  let application: RouteApplication;

  beforeAll(async () => {
    application = await createRouteApplication(identity, undefined, undefined, undefined, {
      FEDERATED_CONTINUATION_URL: `${ALLOWED_ORIGIN}/auth/federated/continue`,
      FEDERATED_LINK_CONTINUATION_URL: LINK_CONTINUATION,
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

  it('writes neither the binding nor the receipt into the logs', async () => {
    application.logLines.length = 0;
    identity.startSignInProviderLink.mockResolvedValueOnce({
      authorizationUrl: AUTHORIZATION_URL,
      browserBinding: BINDING,
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    });
    identity.finishSignInProviderLink.mockResolvedValueOnce(GITHUB_LINK);

    await runRouteCase(application, identity, {
      name: 'start',
      method: 'post',
      path: LINKING,
      url: LINKING,
      body: { provider: 'github' },
      status: 200,
    });
    await runRouteCase(application, identity, {
      name: 'finish',
      method: 'post',
      path: FINISH,
      url: FINISH,
      credential: SESSION_AND_RECEIPT,
      body: {},
      status: 201,
    });

    const logs = application.logLines.join('\n');
    expect(application.logLines.length).toBeGreaterThan(0);
    expect(logs).not.toContain(BINDING);
    expect(logs).not.toContain(RECEIPT);
  });
});

describe('sign-in provider routes without a link continuation', () => {
  const identity: FakeIdentity = createFakeIdentity();
  let application: RouteApplication;

  beforeAll(async () => {
    application = await createRouteApplication(identity);
  });

  afterAll(async () => {
    await application.app.close();
  });

  it('answers the link start 503 upstream.unavailable before creating a flow', async () => {
    await runRouteCase(application, identity, {
      name: 'start',
      method: 'post',
      path: LINKING,
      url: LINKING,
      body: { provider: 'github' },
      status: 503,
      code: 'upstream.unavailable',
      check: (response) => {
        expect(response.body).toMatchObject({ details: { service: 'identity-service' } });
        expect(response.headers['set-cookie']).toBeUndefined();
        expect(identity.startSignInProviderLink).not.toHaveBeenCalled();
      },
    });
  });
});
