import { describe, expect, it, vi } from 'vitest';

import type { ApiCallsQuotaStatus } from '../../../../models/requests/api-calls-quota-status.model.js';
import { CheckApiCallsQuota } from './check-api-calls-quota.use-case.js';

const JANUARY_2027: number = Date.parse('2027-01-01T00:00:00Z');

/** A use case whose quota answers a status, and whose clock reads the given instant. */
function checkAt(
  instant: string,
  status: ApiCallsQuotaStatus | null,
): { check: CheckApiCallsQuota; read: ReturnType<typeof vi.fn> } {
  const read = vi.fn(() => Promise.resolve(status));
  return { check: new CheckApiCallsQuota({ read }, () => Date.parse(instant)), read };
}

describe('CheckApiCallsQuota', () => {
  it('refuses with the whole seconds until the end of the month, computed at the refusal', async () => {
    const { check, read } = checkAt('2026-12-28T18:00:00Z', {
      exceeded: true,
      periodEndsAt: JANUARY_2027,
    });

    await expect(check.execute({ organizationId: 'organization-id' })).resolves.toEqual({
      allowed: false,
      retryAfterSeconds: 280_800,
    });
    expect(read).toHaveBeenCalledExactlyOnceWith('organization-id');
  });

  it('rounds a partial second up and never answers less than 1 second', async () => {
    const late = checkAt('2026-12-31T23:59:59.999Z', {
      exceeded: true,
      periodEndsAt: JANUARY_2027,
    });
    const partial = checkAt('2026-12-31T23:59:58.200Z', {
      exceeded: true,
      periodEndsAt: JANUARY_2027,
    });

    await expect(late.check.execute({ organizationId: 'o' })).resolves.toEqual({
      allowed: false,
      retryAfterSeconds: 1,
    });
    await expect(partial.check.execute({ organizationId: 'o' })).resolves.toEqual({
      allowed: false,
      retryAfterSeconds: 2,
    });
  });

  it('admits while the allowance is not used up, unknown, or reported for a month that ended', async () => {
    for (const status of [
      { exceeded: false, periodEndsAt: JANUARY_2027 },
      null,
      { exceeded: true, periodEndsAt: JANUARY_2027 },
    ]) {
      const { check } = checkAt(
        status?.exceeded === true ? '2027-01-01T00:00:00Z' : '2026-12-28T18:00:00Z',
        status,
      );

      await expect(check.execute({ organizationId: 'o' })).resolves.toEqual({
        allowed: true,
        retryAfterSeconds: 0,
      });
    }
  });

  it('admits without reading anything while enforcement is off', async () => {
    await expect(new CheckApiCallsQuota(null).execute({ organizationId: 'o' })).resolves.toEqual({
      allowed: true,
      retryAfterSeconds: 0,
    });
  });
});
