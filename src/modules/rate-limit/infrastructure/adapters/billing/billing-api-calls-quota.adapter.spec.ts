import { ProblemException } from '@cadenway/nest-common';
import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

import type { BillingServiceClient } from '../../../../../clients/billing-service.client.js';
import { BillingApiCallsQuota } from './billing-api-calls-quota.adapter.js';

type QuotaStatusAnswer = Awaited<ReturnType<BillingServiceClient['getQuotaStatus']>>;

const ORGANIZATION = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2a';
const OTHER_ORGANIZATION = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b31';
const DECEMBER: QuotaStatusAnswer['period'] = {
  start: '2026-12-01T00:00:00Z',
  end: '2027-01-01T00:00:00Z',
};
const POLICY = { statusTtlMs: 60_000, failureTtlMs: 10_000, maxOrganizations: 2 };

/** A Billing answer for December 2026. */
function answer(exceeded: boolean, period = DECEMBER): QuotaStatusAnswer {
  return {
    period,
    apiCalls: exceeded ? { exceeded, retryAfterSeconds: 280_800 } : { exceeded },
    automationRuns: { exceeded: false },
  };
}

describe('BillingApiCallsQuota', () => {
  let now: number;
  let getQuotaStatus: ReturnType<typeof vi.fn<BillingServiceClient['getQuotaStatus']>>;
  let quota: BillingApiCallsQuota;
  let warn: MockInstance<Logger['warn']>;
  let log: MockInstance<Logger['log']>;

  beforeEach(() => {
    now = Date.parse('2026-12-28T18:00:00Z');
    getQuotaStatus = vi.fn<BillingServiceClient['getQuotaStatus']>();
    quota = new BillingApiCallsQuota({ getQuotaStatus }, POLICY, () => now);
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads the status of the organization and keeps it 60 seconds', async () => {
    getQuotaStatus.mockResolvedValueOnce(answer(true)).mockResolvedValueOnce(answer(false));
    const expected = { exceeded: true, periodEndsAt: Date.parse(DECEMBER.end) };

    await expect(quota.read(ORGANIZATION)).resolves.toEqual(expected);
    now += 59_999;
    await expect(quota.read(ORGANIZATION)).resolves.toEqual(expected);
    expect(getQuotaStatus).toHaveBeenCalledExactlyOnceWith(ORGANIZATION);

    now += 1;
    await expect(quota.read(ORGANIZATION)).resolves.toEqual({
      exceeded: false,
      periodEndsAt: Date.parse(DECEMBER.end),
    });
    expect(getQuotaStatus).toHaveBeenCalledTimes(2);
  });

  it('keeps each organization apart', async () => {
    getQuotaStatus.mockImplementation((organizationId: string) =>
      Promise.resolve(answer(organizationId === ORGANIZATION)),
    );

    await expect(quota.read(ORGANIZATION)).resolves.toMatchObject({ exceeded: true });
    await expect(quota.read(OTHER_ORGANIZATION)).resolves.toMatchObject({ exceeded: false });
    expect(getQuotaStatus.mock.calls).toEqual([[ORGANIZATION], [OTHER_ORGANIZATION]]);
  });

  it('shares one Billing read among the concurrent requests of an organization', async () => {
    let release: (value: QuotaStatusAnswer) => void = () => undefined;
    getQuotaStatus.mockReturnValueOnce(
      new Promise<QuotaStatusAnswer>((resolve) => {
        release = resolve;
      }),
    );

    const reads = [quota.read(ORGANIZATION), quota.read(ORGANIZATION), quota.read(ORGANIZATION)];
    release(answer(true));

    const statuses = await Promise.all(reads);
    expect(statuses.every((status) => status?.exceeded === true)).toBe(true);
    expect(getQuotaStatus).toHaveBeenCalledOnce();
  });

  it('reads the status again once the month it describes has ended', async () => {
    now = Date.parse('2026-12-31T23:59:50Z');
    getQuotaStatus
      .mockResolvedValueOnce(answer(true))
      .mockResolvedValueOnce(
        answer(false, { start: '2027-01-01T00:00:00Z', end: '2027-02-01T00:00:00Z' }),
      );

    await expect(quota.read(ORGANIZATION)).resolves.toMatchObject({ exceeded: true });
    now = Date.parse('2027-01-01T00:00:00Z');

    await expect(quota.read(ORGANIZATION)).resolves.toEqual({
      exceeded: false,
      periodEndsAt: Date.parse('2027-02-01T00:00:00Z'),
    });
    expect(getQuotaStatus).toHaveBeenCalledTimes(2);
  });

  it('fails open on any Billing failure, keeps it 10 seconds and logs the outage once', async () => {
    getQuotaStatus
      .mockRejectedValueOnce(
        new ProblemException({
          status: 503,
          code: 'billing.unavailable',
          details: { service: 'billing-service' },
        }),
      )
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(answer(false));

    await expect(quota.read(ORGANIZATION)).resolves.toBeNull();
    now += 9_999;
    await expect(quota.read(ORGANIZATION)).resolves.toBeNull();
    expect(getQuotaStatus).toHaveBeenCalledOnce();

    now += 1;
    await expect(quota.read(ORGANIZATION)).resolves.toBeNull();
    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(
      { reason: 'billing.unavailable' },
      'api call allowance not enforced, billing quota status unavailable',
    );
    expect(JSON.stringify(warn.mock.calls)).not.toContain(ORGANIZATION);

    now += 10_000;
    await expect(quota.read(ORGANIZATION)).resolves.toMatchObject({ exceeded: false });
    expect(log).toHaveBeenCalledExactlyOnceWith(
      'api call allowance enforced again, billing quota status available',
    );
  });

  it('keeps a bounded number of organizations and drops the oldest first', async () => {
    getQuotaStatus.mockImplementation(() => Promise.resolve(answer(false)));
    const third = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b44';

    await quota.read(ORGANIZATION);
    await quota.read(OTHER_ORGANIZATION);
    await quota.read(third);
    await quota.read(OTHER_ORGANIZATION);
    await quota.read(third);
    expect(getQuotaStatus).toHaveBeenCalledTimes(3);

    await quota.read(ORGANIZATION);
    expect(getQuotaStatus).toHaveBeenCalledTimes(4);
  });
});
