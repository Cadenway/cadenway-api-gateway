import { ProblemException } from '@cadenway/nest-common';
import type { ExecutionContext } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { CountDesktopHandoffRedemption } from '../../../../application/use-cases/commands/addresses/count-desktop-handoff-redemption/count-desktop-handoff-redemption.use-case.js';
import { DesktopHandoffRedemptionRateLimitGuard } from './desktop-handoff-redemption-rate-limit.guard.js';

/** Supplies a redemption request and records the response headers. */
function contextOf(headers: Map<string, string>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ method: 'POST', ip: '::ffff:203.0.113.7' }),
      getResponse: () => ({
        setHeader: (name: string, value: string) => headers.set(name, value),
      }),
    }),
  } as unknown as ExecutionContext;
}

describe('DesktopHandoffRedemptionRateLimitGuard', () => {
  it('counts the redemption on the pseudonym of the client address', async () => {
    const consume = vi.fn().mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
    const guard = new DesktopHandoffRedemptionRateLimitGuard(
      new CountDesktopHandoffRedemption(
        { consume, peek: vi.fn() },
        { pseudonymize: (address: string) => `hashed-${address}` },
      ),
    );
    const headers = new Map<string, string>();

    await expect(guard.canActivate(contextOf(headers))).resolves.toBe(true);
    expect(consume).toHaveBeenCalledExactlyOnceWith(
      'desktop-handoff-redemption:hashed-203.0.113.7',
    );
    expect(headers.size).toBe(0);
  });

  it('answers 429 rate-limit.exceeded with Retry-After beyond the quota', async () => {
    const guard = new DesktopHandoffRedemptionRateLimitGuard(
      new CountDesktopHandoffRedemption(
        {
          consume: vi.fn().mockResolvedValue({ allowed: false, retryAfterSeconds: 42 }),
          peek: vi.fn(),
        },
        { pseudonymize: () => 'hashed' },
      ),
    );
    const headers = new Map<string, string>();

    const error: unknown = await guard
      .canActivate(contextOf(headers))
      .catch((value: unknown) => value);

    expect(error).toBeInstanceOf(ProblemException);
    expect((error as ProblemException).problem).toMatchObject({
      status: 429,
      code: 'rate-limit.exceeded',
    });
    expect(headers.get('Retry-After')).toBe('42');
  });
});
