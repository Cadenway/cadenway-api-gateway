import type { CurrentStatusMessage } from '@cadenway/contracts/types/internal/identity-service';
import { getOrganizationContext, type OrganizationContext } from '@cadenway/nest-common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  CAMILLE,
  CAMILLE_TOKEN,
  createFakeIdentity,
  identityProblem,
  identityUnavailable,
  type FakeIdentity,
} from '../../../../../../../tests/support/fake-identity.js';
import { expectPublicResponse } from '../../../../../../../tests/support/public-contract.js';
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

/**
 * Constant PATH
 *
 * @description
 * The public path of the three routes.
 *
 * @type {string}
 */
const PATH: string = '/v1/me/status-message';

/**
 * Constant IN_A_MEETING
 *
 * @description
 * A current message, as identity-service answers it: "En réunion" for 1 hour.
 *
 * @type {CurrentStatusMessage}
 */
const IN_A_MEETING: CurrentStatusMessage = {
  statusMessage: {
    icon: 'users',
    text: 'En réunion',
    clearAfter: '1-hour',
    clearsAt: '2026-11-28T15:30:00Z',
  },
  version: 4,
};

/**
 * Constant LATER_PICTOGRAM
 *
 * @description
 * A message with a pictogram and an expiry choice of a later contract, and a member the public
 * contract does not declare.
 *
 * @type {{ icon: string; text: string; clearAfter: string; clearsAt: null; internalNote: string }}
 */
const LATER_PICTOGRAM = {
  icon: 'rocket',
  text: 'Lancement',
  clearAfter: 'next-week',
  clearsAt: null,
  internalNote: 'never forwarded',
};

/**
 * Constant SAVE
 *
 * @description
 * The body of a save of the dialog.
 *
 * @type {{ icon: string; text: string; clearAfter: string }}
 */
const SAVE = { icon: 'users', text: 'En réunion', clearAfter: '1-hour' };

/**
 * Function expectNoStore
 *
 * @description
 * Checks that an answer stays out of every cache, as `auth.yaml` requires of these routes.
 *
 * @param {request.Response} response - The answer.
 */
function expectNoStore(response: request.Response): void {
  expect(response.headers['cache-control']).toBe('no-store');
}

/**
 * Function expectHeaderIssue
 *
 * @description
 * Checks that a `400 request.invalid` points at `If-Match`.
 *
 * @param {request.Response} response - The answer.
 */
function expectHeaderIssue(response: request.Response): void {
  expect(response.body).toMatchObject({
    details: { issues: [{ in: 'header', path: 'If-Match' }] },
  });
}

/**
 * Constant READ_CASES
 *
 * @description
 * The success and every declared error of `GET /v1/me/status-message`.
 *
 * @type {readonly RouteCase[]}
 */
const READ_CASES: readonly RouteCase[] = [
  {
    name: 'GET answers the current message of the account of the session, with its version as ETag',
    method: 'get',
    path: PATH,
    url: PATH,
    credential: 'session-without-organization',
    arrange: ({ identity }) => identity.getStatusMessage.mockResolvedValue(IN_A_MEETING),
    status: 200,
    check: (response, { identity }) => {
      expect(response.body).toStrictEqual(IN_A_MEETING);
      expect(response.headers.etag).toBe('"4"');
      expectNoStore(response);
      expect(identity.getStatusMessage).toHaveBeenCalledExactlyOnceWith(CAMILLE.id);
    },
  },
  {
    name: 'GET answers no message with version 0 and ETag "0" before the first change',
    method: 'get',
    path: PATH,
    url: PATH,
    arrange: ({ identity }) =>
      identity.getStatusMessage.mockResolvedValue({ statusMessage: null, version: 0 }),
    status: 200,
    check: (response) => {
      expect(response.body).toStrictEqual({ statusMessage: null, version: 0 });
      expect(response.headers.etag).toBe('"0"');
    },
  },
  {
    name: 'GET passes an extensible pictogram on and keeps the members of the contract only',
    method: 'get',
    path: PATH,
    url: PATH,
    arrange: ({ identity }) =>
      identity.getStatusMessage.mockResolvedValue({ statusMessage: LATER_PICTOGRAM, version: 9 }),
    status: 200,
    check: (response) => {
      expect(response.body).toStrictEqual({
        statusMessage: {
          icon: 'rocket',
          text: 'Lancement',
          clearAfter: 'next-week',
          clearsAt: null,
        },
        version: 9,
      });
    },
  },
  {
    name: 'GET answers 401 auth.session-required without a cookie, calling nothing',
    method: 'get',
    path: PATH,
    url: PATH,
    credential: 'none',
    status: 401,
    code: 'auth.session-required',
    check: (response, { identity }) => {
      expectNoStore(response);
      expect(identity.getStatusMessage).not.toHaveBeenCalled();
    },
  },
  {
    name: 'GET answers 401 auth.session-expired when the account is gone',
    method: 'get',
    path: PATH,
    url: PATH,
    arrange: ({ identity }) =>
      identity.getStatusMessage.mockRejectedValue(identityProblem(404, 'user.not-found')),
    status: 401,
    code: 'auth.session-expired',
  },
  {
    name: 'GET refuses a personal API token after its introspection, calling nothing else',
    method: 'get',
    path: PATH,
    url: PATH,
    credential: 'tasks-token',
    status: 403,
    code: 'auth.api-token-not-accepted',
    check: (response, { identity }) => {
      expectNoStore(response);
      expect(identity.introspectApiToken).toHaveBeenCalledTimes(1);
      expect(identity.getStatusMessage).not.toHaveBeenCalled();
    },
  },
  {
    name: 'GET answers 429 beyond the quota of the session, with Retry-After',
    method: 'get',
    path: PATH,
    url: PATH,
    arrange: ({ counter }) =>
      counter.consume.mockResolvedValue({ allowed: false, retryAfterSeconds: 21 }),
    status: 429,
    code: 'rate-limit.exceeded',
    check: (response, { identity }) => {
      expect(response.headers['retry-after']).toBe('21');
      expect(identity.getStatusMessage).not.toHaveBeenCalled();
    },
  },
  {
    name: 'GET answers 503 when identity-service cannot answer',
    method: 'get',
    path: PATH,
    url: PATH,
    arrange: ({ identity }) => identity.getStatusMessage.mockRejectedValue(identityUnavailable()),
    status: 503,
    code: 'upstream.unavailable',
    check: expectNoStore,
  },
  {
    name: 'GET answers 503 upstream.failed when identity-service does not serve the route yet',
    method: 'get',
    path: PATH,
    url: PATH,
    arrange: ({ identity }) =>
      identity.getStatusMessage.mockRejectedValue(identityProblem(404, 'http.not-found')),
    status: 503,
    code: 'upstream.failed',
  },
  {
    name: 'GET answers an internal 400 it does not declare as 503 upstream.failed',
    method: 'get',
    path: PATH,
    url: PATH,
    arrange: ({ identity }) =>
      identity.getStatusMessage.mockRejectedValue(identityProblem(400, 'request.invalid')),
    status: 503,
    code: 'upstream.failed',
  },
];

/**
 * Constant SAVE_CASES
 *
 * @description
 * The success and every declared error of `PUT /v1/me/status-message`.
 *
 * @type {readonly RouteCase[]}
 */
const SAVE_CASES: readonly RouteCase[] = [
  {
    name: 'PUT saves the whole message for the account of the session, relaying If-Match unchanged',
    method: 'put',
    path: PATH,
    url: PATH,
    credential: 'session-without-organization',
    body: SAVE,
    headers: { 'If-Match': '"4"' },
    arrange: ({ identity }) =>
      identity.setStatusMessage.mockResolvedValue({ ...IN_A_MEETING, version: 5 }),
    status: 200,
    check: (response, { identity }) => {
      expect(response.body).toStrictEqual({ ...IN_A_MEETING, version: 5 });
      expect(response.headers.etag).toBe('"5"');
      expectNoStore(response);
      expect(identity.setStatusMessage).toHaveBeenCalledExactlyOnceWith(CAMILLE.id, SAVE, '"4"');
    },
  },
  {
    name: 'PUT without If-Match saves unconditionally',
    method: 'put',
    path: PATH,
    url: PATH,
    body: { icon: 'headphones', text: 'Concentration', clearAfter: 'never' },
    arrange: ({ identity }) =>
      identity.setStatusMessage.mockResolvedValue({
        statusMessage: {
          icon: 'headphones',
          text: 'Concentration',
          clearAfter: 'never',
          clearsAt: null,
        },
        version: 1,
      }),
    status: 200,
    check: (response, { identity }) => {
      expect(response.headers.etag).toBe('"1"');
      expect(identity.setStatusMessage).toHaveBeenCalledWith(
        CAMILLE.id,
        { icon: 'headphones', text: 'Concentration', clearAfter: 'never' },
        undefined,
      );
    },
  },
  ...['W/"4"', '4', '""', '"04"', '"4", "5"', '*'].map((ifMatch: string): RouteCase => ({
    name: `PUT refuses If-Match ${ifMatch} before any call`,
    method: 'put',
    path: PATH,
    url: PATH,
    body: SAVE,
    headers: { 'If-Match': ifMatch },
    status: 400,
    code: 'request.invalid',
    check: (response, { identity }) => {
      expectHeaderIssue(response);
      expectNoStore(response);
      expect(identity.setStatusMessage).not.toHaveBeenCalled();
    },
  })),
  ...(
    [
      ['a blank text', { ...SAVE, text: '   ' }],
      ['a text over 80 UTF-16 code units', { ...SAVE, text: '\u{1F680}'.repeat(41) }],
      ['a text with a line break', { ...SAVE, text: 'En\nréunion' }],
      ['an unknown pictogram', { ...SAVE, icon: 'rocket' }],
      ['an unknown expiry choice', { ...SAVE, clearAfter: '2-hours' }],
      ['a missing member', { icon: 'users', text: 'En réunion' }],
      ['a member the contract does not declare', { ...SAVE, clearsAt: '2026-11-28T15:30:00Z' }],
    ] as const
  ).map(([label, body]): RouteCase => ({
    name: `PUT refuses ${label} before any call`,
    method: 'put',
    path: PATH,
    url: PATH,
    body,
    status: 400,
    code: 'request.invalid',
    check: (_response, { identity }) => {
      expect(identity.setStatusMessage).not.toHaveBeenCalled();
    },
  })),
  {
    name: 'PUT relays 400 request.invalid of identity-service with its issues',
    method: 'put',
    path: PATH,
    url: PATH,
    body: SAVE,
    arrange: ({ identity }) =>
      identity.setStatusMessage.mockRejectedValue(
        identityProblem(400, 'request.invalid', {
          issues: [{ in: 'body', path: 'text', code: 'too_big', message: 'Too long' }],
        }),
      ),
    status: 400,
    code: 'request.invalid',
    check: (response) => {
      expect(response.body).toMatchObject({ details: { issues: [{ path: 'text' }] } });
    },
  },
  {
    name: 'PUT answers 401 auth.session-expired when the account is gone',
    method: 'put',
    path: PATH,
    url: PATH,
    body: SAVE,
    arrange: ({ identity }) =>
      identity.setStatusMessage.mockRejectedValue(identityProblem(404, 'user.not-found')),
    status: 401,
    code: 'auth.session-expired',
  },
  {
    name: 'PUT refuses a personal API token',
    method: 'put',
    path: PATH,
    url: PATH,
    credential: 'members-token',
    origin: null,
    body: SAVE,
    status: 403,
    code: 'auth.api-token-not-accepted',
    check: (_response, { identity }) => {
      expect(identity.setStatusMessage).not.toHaveBeenCalled();
    },
  },
  {
    name: 'PUT refuses a session request from another site',
    method: 'put',
    path: PATH,
    url: PATH,
    origin: 'https://elsewhere.example',
    body: SAVE,
    status: 403,
    code: 'auth.csrf-rejected',
    check: (_response, { identity }) => {
      expect(identity.setStatusMessage).not.toHaveBeenCalled();
    },
  },
  {
    name: 'PUT relays 412 request.version-mismatch with the current version',
    method: 'put',
    path: PATH,
    url: PATH,
    body: SAVE,
    headers: { 'If-Match': '"3"' },
    arrange: ({ identity }) =>
      identity.setStatusMessage.mockRejectedValue(
        identityProblem(412, 'request.version-mismatch', { version: 4 }),
      ),
    status: 412,
    code: 'request.version-mismatch',
    check: (response) => {
      expect(response.body).toMatchObject({ details: { version: 4 } });
      expect(response.body).not.toHaveProperty('details.service');
      expect(response.headers.etag).toBeUndefined();
      expectNoStore(response);
    },
  },
  {
    name: 'PUT answers 429 beyond the quota',
    method: 'put',
    path: PATH,
    url: PATH,
    body: SAVE,
    arrange: ({ counter }) =>
      counter.consume.mockResolvedValue({ allowed: false, retryAfterSeconds: 7 }),
    status: 429,
    code: 'rate-limit.exceeded',
  },
  {
    name: 'PUT answers 503 when identity-service cannot answer',
    method: 'put',
    path: PATH,
    url: PATH,
    body: SAVE,
    arrange: ({ identity }) => identity.setStatusMessage.mockRejectedValue(identityUnavailable()),
    status: 503,
    code: 'upstream.unavailable',
  },
  {
    name: 'PUT answers 503 upstream.failed when identity-service does not serve the route yet',
    method: 'put',
    path: PATH,
    url: PATH,
    body: SAVE,
    arrange: ({ identity }) =>
      identity.setStatusMessage.mockRejectedValue(identityProblem(404, 'http.not-found')),
    status: 503,
    code: 'upstream.failed',
  },
];

/**
 * Constant CLEAR_CASES
 *
 * @description
 * The success and every declared error of `DELETE /v1/me/status-message`.
 *
 * @type {readonly RouteCase[]}
 */
const CLEAR_CASES: readonly RouteCase[] = [
  {
    name: 'DELETE clears the message of the account of the session, relaying If-Match and the ETag after the clear',
    method: 'delete',
    path: PATH,
    url: PATH,
    credential: 'session-without-organization',
    headers: { 'If-Match': '"5"' },
    arrange: ({ identity }) => identity.clearStatusMessage.mockResolvedValue({ etag: '"6"' }),
    status: 204,
    check: (response, { identity }) => {
      expect(response.text).toBe('');
      expect(response.headers.etag).toBe('"6"');
      expectNoStore(response);
      expect(identity.clearStatusMessage).toHaveBeenCalledExactlyOnceWith(CAMILLE.id, '"5"');
    },
  },
  {
    name: 'DELETE without If-Match clears unconditionally, answering the unchanged version',
    method: 'delete',
    path: PATH,
    url: PATH,
    arrange: ({ identity }) => identity.clearStatusMessage.mockResolvedValue({ etag: '"0"' }),
    status: 204,
    check: (response, { identity }) => {
      expect(response.headers.etag).toBe('"0"');
      expect(identity.clearStatusMessage).toHaveBeenCalledWith(CAMILLE.id, undefined);
    },
  },
  ...['W/"5"', '5', '"-1"'].map((ifMatch: string): RouteCase => ({
    name: `DELETE refuses If-Match ${ifMatch} before any call`,
    method: 'delete',
    path: PATH,
    url: PATH,
    headers: { 'If-Match': ifMatch },
    status: 400,
    code: 'request.invalid',
    check: (response, { identity }) => {
      expectHeaderIssue(response);
      expect(identity.clearStatusMessage).not.toHaveBeenCalled();
    },
  })),
  {
    name: 'DELETE relays 400 request.invalid of identity-service',
    method: 'delete',
    path: PATH,
    url: PATH,
    arrange: ({ identity }) =>
      identity.clearStatusMessage.mockRejectedValue(identityProblem(400, 'request.invalid')),
    status: 400,
    code: 'request.invalid',
  },
  {
    name: 'DELETE answers 401 auth.session-expired when the account is gone',
    method: 'delete',
    path: PATH,
    url: PATH,
    arrange: ({ identity }) =>
      identity.clearStatusMessage.mockRejectedValue(identityProblem(404, 'user.not-found')),
    status: 401,
    code: 'auth.session-expired',
  },
  {
    name: 'DELETE refuses a personal API token',
    method: 'delete',
    path: PATH,
    url: PATH,
    credential: 'members-token',
    origin: null,
    status: 403,
    code: 'auth.api-token-not-accepted',
    check: (_response, { identity }) => {
      expect(identity.clearStatusMessage).not.toHaveBeenCalled();
    },
  },
  {
    name: 'DELETE relays 412 request.version-mismatch with the current version',
    method: 'delete',
    path: PATH,
    url: PATH,
    headers: { 'If-Match': '"4"' },
    arrange: ({ identity }) =>
      identity.clearStatusMessage.mockRejectedValue(
        identityProblem(412, 'request.version-mismatch', { version: 5 }),
      ),
    status: 412,
    code: 'request.version-mismatch',
    check: (response) => {
      expect(response.body).toMatchObject({ details: { version: 5 } });
      expect(response.headers.etag).toBeUndefined();
    },
  },
  {
    name: 'DELETE answers 429 beyond the quota',
    method: 'delete',
    path: PATH,
    url: PATH,
    arrange: ({ counter }) =>
      counter.consume.mockResolvedValue({ allowed: false, retryAfterSeconds: 3 }),
    status: 429,
    code: 'rate-limit.exceeded',
  },
  {
    name: 'DELETE answers 503 when identity-service cannot answer',
    method: 'delete',
    path: PATH,
    url: PATH,
    arrange: ({ identity }) =>
      identity.clearStatusMessage.mockRejectedValue(identityUnavailable('timeout')),
    status: 503,
    code: 'upstream.timeout',
  },
  {
    name: 'DELETE answers 503 upstream.failed when identity-service does not serve the route yet',
    method: 'delete',
    path: PATH,
    url: PATH,
    arrange: ({ identity }) =>
      identity.clearStatusMessage.mockRejectedValue(identityProblem(404, 'http.not-found')),
    status: 503,
    code: 'upstream.failed',
  },
];

describe('the status message under /v1/me/status-message', () => {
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
    expectEveryDeclaredStatus([...READ_CASES, ...SAVE_CASES, ...CLEAR_CASES]);
  });

  it.each(
    [...READ_CASES, ...SAVE_CASES, ...CLEAR_CASES].map(
      (routeCase: RouteCase) => [routeCase.name, routeCase] as const,
    ),
  )('%s', async (_name, routeCase) => {
    await runRouteCase(application, identity, routeCase);
  });

  it('keeps a malformed JSON body out of caches, before the route guards and any call', async () => {
    const response: request.Response = await request(application.server)
      .put(PATH)
      .set('Cookie', `__Host-cw_session=${CAMILLE_TOKEN}`)
      .set('Origin', ALLOWED_ORIGIN)
      .set('Content-Type', 'application/json')
      .send('{"icon":');

    expectPublicResponse('put', PATH, response);
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ code: 'request.invalid' });
    expectNoStore(response);
    expect(identity.setStatusMessage).not.toHaveBeenCalled();
  });

  it('answers a read with the previous ETag in full after the message expired, never 304', async () => {
    identity.getStatusMessage
      .mockResolvedValueOnce(IN_A_MEETING)
      .mockResolvedValueOnce({ statusMessage: null, version: 4 });
    const before: request.Response = await runRouteCase(application, identity, {
      name: 'before the expiry',
      method: 'get',
      path: PATH,
      url: PATH,
      status: 200,
    });

    const after: request.Response = await runRouteCase(application, identity, {
      name: 'after the expiry, with the previous validators',
      method: 'get',
      path: PATH,
      url: PATH,
      headers: {
        'If-None-Match': String(before.headers.etag),
        'If-Modified-Since': 'Sat, 28 Nov 2026 15:31:00 GMT',
      },
      status: 200,
    });

    expect(before.headers.etag).toBe('"4"');
    expect(after.body).toStrictEqual({ statusMessage: null, version: 4 });
    expect(after.headers.etag).toBe('"4"');
    expectNoStore(after);
    expect(identity.getStatusMessage).toHaveBeenCalledTimes(2);
  });

  it('answers a read with If-None-Match * in full, never 304', async () => {
    identity.getStatusMessage.mockResolvedValue(IN_A_MEETING);

    const response: request.Response = await runRouteCase(application, identity, {
      name: 'wildcard validator',
      method: 'get',
      path: PATH,
      url: PATH,
      headers: { 'If-None-Match': '*' },
      status: 200,
    });

    expect(response.body).toStrictEqual(IN_A_MEETING);
  });

  it('reads a lower-case if-match like If-Match', async () => {
    identity.clearStatusMessage.mockResolvedValue({ etag: '"8"' });

    await runRouteCase(application, identity, {
      name: 'lower-case header',
      method: 'delete',
      path: PATH,
      url: PATH,
      headers: { 'if-match': '"7"' },
      status: 204,
    });

    expect(identity.clearStatusMessage).toHaveBeenCalledWith(CAMILLE.id, '"7"');
  });

  it('calls identity-service as the user of the session, without an organization it does not need', async () => {
    let context: OrganizationContext | undefined;
    identity.setStatusMessage.mockImplementation(() => {
      context = getOrganizationContext();
      return Promise.resolve(IN_A_MEETING);
    });

    await runRouteCase(application, identity, {
      name: 'save',
      method: 'put',
      path: PATH,
      url: PATH,
      credential: 'session-without-organization',
      body: SAVE,
      status: 200,
    });

    expect(context).toMatchObject({ actor: { type: 'user', id: CAMILLE.id } });
  });

  it('never writes the text of a message on a log line', async () => {
    identity.setStatusMessage.mockResolvedValue({
      statusMessage: {
        icon: 'users',
        text: 'Rendez-vous médical',
        clearAfter: '1-hour',
        clearsAt: '2026-11-28T15:30:00Z',
      },
      version: 5,
    });

    await runRouteCase(application, identity, {
      name: 'private text',
      method: 'put',
      path: PATH,
      url: PATH,
      body: { ...SAVE, text: 'Rendez-vous médical' },
      status: 200,
    });

    expect(application.logLines.join('\n')).not.toContain('Rendez-vous');
  });
});
