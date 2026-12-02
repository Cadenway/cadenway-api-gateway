import { ProblemException } from '@cadenway/nest-common';
import type { ExecutionContext } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { attachVerifiedCredential } from '../../../../../../presentation/http/session/request-session.js';
import { CountAnonymousRequest } from '../../../../application/use-cases/commands/addresses/count-anonymous-request/count-anonymous-request.use-case.js';
import { CountRequest } from '../../../../application/use-cases/commands/requests/count-request/count-request.use-case.js';
import { MeterApiCall } from '../../../../application/use-cases/commands/requests/meter-api-call/meter-api-call.use-case.js';
import { CheckApiCallsQuota } from '../../../../application/use-cases/queries/requests/check-api-calls-quota/check-api-calls-quota.use-case.js';
import type { ApiCallsQuotaStatus } from '../../../../application/models/requests/api-calls-quota-status.model.js';
import type { RequestAllowance } from '../../../../application/models/requests/request-allowance.model.js';
import { RateLimitGuard } from './rate-limit.guard.js';

/**
 * Constant ALLOWED
 *
 * @description
 * What a counter answers for a request within its quota.
 *
 * @type {RequestAllowance}
 */
const ALLOWED: RequestAllowance = { allowed: true, retryAfterSeconds: 0 };

/**
 * Function contextOf
 *
 * @description
 * An HTTP execution context around a request and a response that records its headers.
 *
 * @param {object} request - The request.
 * @param {Map<string, string>} headers - Where the response headers are recorded.
 * @returns {ExecutionContext} The context.
 */
function contextOf(request: object, headers: Map<string, string>): ExecutionContext {
  const response = {
    setHeader: (name: string, value: string): void => {
      headers.set(name, value);
    },
  };
  return {
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
  } as unknown as ExecutionContext;
}

/**
 * Function guardAnswering
 *
 * @description
 * A guard whose credential counter and anonymous counter answer allowances. The pseudonym of an
 * address is `pseudonym-of-<address>`.
 *
 * @param {RequestAllowance} credential - What the counter of the credentials answers.
 * @param {RequestAllowance} anonymous - What the counter of the requests without one answers.
 * @returns {{ guard: RateLimitGuard; consume: ReturnType<typeof vi.fn>; consumeAnonymous: ReturnType<typeof vi.fn>; meter: ReturnType<typeof vi.fn> }} The guard and the mocks.
 */
function guardAnswering(
  credential: RequestAllowance,
  anonymous: RequestAllowance = ALLOWED,
  quota: ApiCallsQuotaStatus | null = null,
): {
  guard: RateLimitGuard;
  consume: ReturnType<typeof vi.fn>;
  consumeAnonymous: ReturnType<typeof vi.fn>;
  meter: ReturnType<typeof vi.fn>;
  readQuota: ReturnType<typeof vi.fn>;
} {
  const consume = vi.fn(() => Promise.resolve(credential));
  const consumeAnonymous = vi.fn(() => Promise.resolve(anonymous));
  const meter = vi.fn();
  const readQuota = vi.fn(() => Promise.resolve(quota));
  const guard: RateLimitGuard = new RateLimitGuard(
    new CountRequest({ consume, peek: vi.fn() }),
    new CountAnonymousRequest(
      { consume: consumeAnonymous, peek: vi.fn() },
      { pseudonymize: (address: string): string => `pseudonym-of-${address}` },
    ),
    new MeterApiCall({ count: meter }),
    new CheckApiCallsQuota({ read: readQuota }, () => NOW),
  );
  return { guard, consume, consumeAnonymous, meter, readQuota };
}

/**
 * Constant NOW
 *
 * @description
 * The clock of the quota checks: 28 December 2026 at 18:00 UTC.
 *
 * @type {number}
 */
const NOW: number = Date.parse('2026-12-28T18:00:00Z');

/**
 * Constant JANUARY_2027
 *
 * @description
 * The end of December 2026, the period of the quota statuses of these tests.
 *
 * @type {number}
 */
const JANUARY_2027: number = Date.parse('2027-01-01T00:00:00Z');

/**
 * Function tokenRequest
 *
 * @description
 * A request carrying a verified personal API token of an organization.
 *
 * @returns {object} The request.
 */
function tokenRequest(): object {
  const request: object = {};
  attachVerifiedCredential(request, {
    kind: 'api-token',
    id: 'token-id',
    userId: 'user-id',
    organizationId: 'organization-id',
  });
  return request;
}

describe('RateLimitGuard', () => {
  it('counts a request without a verified credential on the pseudonym of its client address', async () => {
    const { guard, consume, consumeAnonymous } = guardAnswering({
      allowed: false,
      retryAfterSeconds: 5,
    });

    await expect(guard.canActivate(contextOf({ ip: '203.0.113.7' }, new Map()))).resolves.toBe(
      true,
    );
    expect(consumeAnonymous).toHaveBeenCalledWith('anonymous:pseudonym-of-203.0.113.7');
    expect(consume).not.toHaveBeenCalled();
  });

  it('counts an IPv4 client of a dual-stack socket as its IPv4 address', async () => {
    const { guard, consumeAnonymous } = guardAnswering(ALLOWED);

    await guard.canActivate(contextOf({ ip: '::ffff:203.0.113.7' }, new Map()));

    expect(consumeAnonymous).toHaveBeenCalledWith('anonymous:pseudonym-of-203.0.113.7');
  });

  it('answers 429 rate-limit.exceeded with Retry-After beyond the quota of the address', async () => {
    const { guard } = guardAnswering(ALLOWED, { allowed: false, retryAfterSeconds: 37 });
    const headers: Map<string, string> = new Map<string, string>();

    const refusal: unknown = await guard
      .canActivate(contextOf({ ip: '203.0.113.7' }, headers))
      .catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(ProblemException);
    expect((refusal as ProblemException).problem).toMatchObject({
      status: 429,
      code: 'rate-limit.exceeded',
      title: 'Trop de requêtes : réessayez dans un instant.',
      detail: 'Too many requests from this client; retry after the delay of Retry-After.',
    });
    expect(headers.get('Retry-After')).toBe('37');
    expect([...headers.keys()]).toEqual(['Retry-After']);
  });

  it('counts the request on the id of its credential, never on a secret nor on its address', async () => {
    const { guard, consume, consumeAnonymous } = guardAnswering(ALLOWED, {
      allowed: false,
      retryAfterSeconds: 5,
    });
    const request: object = { ip: '203.0.113.7' };
    attachVerifiedCredential(request, { kind: 'api-token', id: 'token-id', userId: 'user-id' });

    await expect(guard.canActivate(contextOf(request, new Map()))).resolves.toBe(true);
    expect(consume).toHaveBeenCalledWith('api-token:token-id');
    expect(consumeAnonymous).not.toHaveBeenCalled();
  });

  it('answers 429 rate-limit.exceeded with Retry-After beyond the quota of the credential', async () => {
    const { guard } = guardAnswering({ allowed: false, retryAfterSeconds: 42 });
    const request: object = {};
    const headers: Map<string, string> = new Map<string, string>();
    attachVerifiedCredential(request, { kind: 'session', id: 'session-id', userId: 'user-id' });

    const refusal: unknown = await guard
      .canActivate(contextOf(request, headers))
      .catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(ProblemException);
    expect((refusal as ProblemException).problem).toMatchObject({
      status: 429,
      code: 'rate-limit.exceeded',
      title: 'Trop de requêtes : réessayez dans un instant.',
      detail: 'Too many requests for this credential; retry after the delay of Retry-After.',
    });
    expect(headers.get('Retry-After')).toBe('42');
    expect([...headers.keys()]).toEqual(['Retry-After']);
  });

  it('meters an admitted request of a personal API token for its organization', async () => {
    const { guard, meter } = guardAnswering(ALLOWED);
    const request: object = {};
    attachVerifiedCredential(request, {
      kind: 'api-token',
      id: 'token-id',
      userId: 'user-id',
      organizationId: 'organization-id',
    });

    await expect(guard.canActivate(contextOf(request, new Map()))).resolves.toBe(true);
    expect(meter).toHaveBeenCalledExactlyOnceWith('organization-id', 'token-id');
  });

  it('never meters a refused token request, a session or a request without a credential', async () => {
    const refused = guardAnswering({ allowed: false, retryAfterSeconds: 9 });
    const token: object = {};
    attachVerifiedCredential(token, {
      kind: 'api-token',
      id: 'token-id',
      userId: 'user-id',
      organizationId: 'organization-id',
    });
    await expect(refused.guard.canActivate(contextOf(token, new Map()))).rejects.toBeInstanceOf(
      ProblemException,
    );

    const admitted = guardAnswering(ALLOWED);
    const session: object = {};
    attachVerifiedCredential(session, { kind: 'session', id: 'session-id', userId: 'user-id' });
    await admitted.guard.canActivate(contextOf(session, new Map()));
    await admitted.guard.canActivate(contextOf({ ip: '203.0.113.7' }, new Map()));

    expect(refused.meter).not.toHaveBeenCalled();
    expect(admitted.meter).not.toHaveBeenCalled();
  });

  it('answers 429 quota.api-calls-exceeded until the next UTC month and does not meter the request', async () => {
    const { guard, meter, readQuota } = guardAnswering(ALLOWED, ALLOWED, {
      exceeded: true,
      periodEndsAt: JANUARY_2027,
    });
    const headers: Map<string, string> = new Map<string, string>();

    const refusal: unknown = await guard
      .canActivate(contextOf(tokenRequest(), headers))
      .catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(ProblemException);
    expect((refusal as ProblemException).problem).toMatchObject({
      status: 429,
      code: 'quota.api-calls-exceeded',
      title: 'Too Many Requests',
      detail: 'The organization has used its monthly API call allowance.',
    });
    expect(headers.get('Retry-After')).toBe('280800');
    expect([...headers.keys()]).toEqual(['Retry-After']);
    expect(readQuota).toHaveBeenCalledExactlyOnceWith('organization-id');
    expect(meter).not.toHaveBeenCalled();
  });

  it('admits and meters a token request while the allowance is not used up or unknown', async () => {
    for (const quota of [{ exceeded: false, periodEndsAt: JANUARY_2027 }, null]) {
      const { guard, meter } = guardAnswering(ALLOWED, ALLOWED, quota);

      await expect(guard.canActivate(contextOf(tokenRequest(), new Map()))).resolves.toBe(true);
      expect(meter).toHaveBeenCalledExactlyOnceWith('organization-id', 'token-id');
    }
  });

  it('never checks the allowance for a session, a request without a credential or a refused token', async () => {
    const admitted = guardAnswering(ALLOWED, ALLOWED, {
      exceeded: true,
      periodEndsAt: JANUARY_2027,
    });
    const session: object = {};
    attachVerifiedCredential(session, {
      kind: 'session',
      id: 'session-id',
      userId: 'user-id',
      organizationId: 'organization-id',
    });
    await expect(admitted.guard.canActivate(contextOf(session, new Map()))).resolves.toBe(true);
    await expect(
      admitted.guard.canActivate(contextOf({ ip: '203.0.113.7' }, new Map())),
    ).resolves.toBe(true);

    const limited = guardAnswering({ allowed: false, retryAfterSeconds: 4 }, ALLOWED, {
      exceeded: true,
      periodEndsAt: JANUARY_2027,
    });
    const refusal: unknown = await limited.guard
      .canActivate(contextOf(tokenRequest(), new Map()))
      .catch((error: unknown) => error);

    expect((refusal as ProblemException).problem.code).toBe('rate-limit.exceeded');
    expect(admitted.readQuota).not.toHaveBeenCalled();
    expect(limited.readQuota).not.toHaveBeenCalled();
  });
});
