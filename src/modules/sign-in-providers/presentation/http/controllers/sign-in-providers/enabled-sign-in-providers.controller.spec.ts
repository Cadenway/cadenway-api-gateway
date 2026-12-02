import type request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  createFakeIdentity,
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
import { routeNotServed } from '../../../../../../problems/upstream-answer.js';

const ENABLED_PATH = '/v1/auth/sign-in-providers';

/** Checks the cache policy of the route, errors included. */
function expectNoStore(response: request.Response): void {
  expect(response.headers['cache-control']).toBe('no-store');
}

/** The cases of `GET /v1/auth/sign-in-providers`. */
const ENABLED_CASES: readonly RouteCase[] = [
  {
    name: 'lists the configured providers without a credential, ignoring a stale cookie',
    method: 'get',
    path: ENABLED_PATH,
    url: ENABLED_PATH,
    credential: { cookie: 'stale-session', bearer: 'Bearer stale-token' },
    arrange: ({ identity }) => {
      identity.listEnabledSignInProviders.mockResolvedValueOnce({
        providers: [{ provider: 'github' }],
      });
    },
    status: 200,
    check: (response, { identity }) => {
      expect(response.body).toEqual({ providers: [{ provider: 'github' }] });
      expectNoStore(response);
      expect(identity.introspect).not.toHaveBeenCalled();
      expect(identity.introspectApiToken).not.toHaveBeenCalled();
    },
  },
  {
    name: 'lists no provider when none is configured',
    method: 'get',
    path: ENABLED_PATH,
    url: ENABLED_PATH,
    credential: 'none',
    arrange: ({ identity }) => {
      identity.listEnabledSignInProviders.mockResolvedValueOnce({ providers: [] });
    },
    status: 200,
    check: (response) => {
      expect(response.body).toEqual({ providers: [] });
    },
  },
  {
    name: 'counts the request against its client address',
    method: 'get',
    path: ENABLED_PATH,
    url: ENABLED_PATH,
    credential: 'none',
    arrange: ({ anonymousCounter }) => {
      anonymousCounter.consume.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 5 });
    },
    status: 429,
    code: 'rate-limit.exceeded',
    check: (response, { identity }) => {
      expect(response.headers['retry-after']).toBe('5');
      expectNoStore(response);
      expect(identity.listEnabledSignInProviders).not.toHaveBeenCalled();
    },
  },
  {
    name: 'answers 503 upstream.unavailable with Retry-After while identity-service does not serve the route',
    method: 'get',
    path: ENABLED_PATH,
    url: ENABLED_PATH,
    credential: 'none',
    arrange: ({ identity }) => {
      identity.listEnabledSignInProviders.mockRejectedValueOnce(
        routeNotServed('identity-service', 'listEnabledSignInProvidersInternal', 30, undefined),
      );
    },
    status: 503,
    code: 'upstream.unavailable',
    check: (response) => {
      expect(response.body).toMatchObject({ details: { service: 'identity-service' } });
      expect(response.headers['retry-after']).toBe('30');
      expectNoStore(response);
    },
  },
];

describe('GET /v1/auth/sign-in-providers', () => {
  const identity: FakeIdentity = createFakeIdentity();
  let application: RouteApplication;

  beforeAll(async () => {
    application = await createRouteApplication(identity);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  afterAll(async () => {
    await application.app.close();
  });

  it('exercises every status the operation declares', () => {
    expectEveryDeclaredStatus(ENABLED_CASES);
  });

  it.each(ENABLED_CASES.map((routeCase) => [routeCase.name, routeCase] as const))(
    '%s',
    async (_name, routeCase) => {
      await runRouteCase(application, identity, routeCase);
    },
  );
});
