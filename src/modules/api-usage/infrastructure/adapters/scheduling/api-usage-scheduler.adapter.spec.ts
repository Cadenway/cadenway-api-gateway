import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiUsageMeter } from '../../../application/services/api-usage/api-usage-meter.service.js';
import { FlushApiUsage } from '../../../application/use-cases/commands/api-usage/flush-api-usage/flush-api-usage.use-case.js';
import { PublishApiUsage } from '../../../application/use-cases/commands/api-usage/publish-api-usage/publish-api-usage.use-case.js';
import { API_USAGE_FLUSH_BUDGET_MS, ApiUsageScheduler } from './api-usage-scheduler.adapter.js';

const CALL = {
  organizationId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f',
  apiTokenId: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d71',
};

describe('ApiUsageScheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-02T09:14:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function fixture() {
    const publish = vi.fn(() => Promise.resolve());
    const monitor = {
      windowDropped: vi.fn(),
      publishingFailed: vi.fn(),
      publishingRecovered: vi.fn(),
      windowsAbandoned: vi.fn(),
    };
    const meter = new ApiUsageMeter(
      { publish },
      monitor,
      () => Date.now(),
      () => crypto.randomUUID(),
    );
    const scheduler = new ApiUsageScheduler(new PublishApiUsage(meter), new FlushApiUsage(meter));
    return { meter, publish, scheduler };
  }

  it('publishes a window within a second of its end once the application started', async () => {
    const f = fixture();
    f.scheduler.onApplicationBootstrap();
    f.meter.record(CALL);

    await vi.advanceTimersByTimeAsync(59_000);
    expect(f.publish).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(f.publish).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ ...CALL, calls: 1, windowEnd: '2026-12-02T09:15:00.000Z' }),
    );
    await f.scheduler.onApplicationShutdown();
  });

  it('stops the passes and flushes the open window on shutdown', async () => {
    const f = fixture();
    f.scheduler.onApplicationBootstrap();
    f.meter.record(CALL);
    await vi.advanceTimersByTimeAsync(10_000);

    await f.scheduler.onApplicationShutdown();
    expect(f.publish).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ calls: 1, windowEnd: '2026-12-02T09:14:10.000Z' }),
    );
    expect(vi.getTimerCount()).toBeLessThanOrEqual(1);
    expect(API_USAGE_FLUSH_BUDGET_MS).toBe(3000);

    f.meter.record(CALL);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(f.publish).toHaveBeenCalledTimes(1);
  });
});
