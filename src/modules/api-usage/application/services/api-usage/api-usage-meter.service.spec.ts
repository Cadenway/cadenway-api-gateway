import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ApiUsageRecord } from '../../models/api-usage/api-usage-record.model.js';
import type { ApiUsageMonitor } from '../../ports/outbound/logging/api-usage/api-usage-monitor.port.js';
import { API_USAGE_MAX_PENDING_WINDOWS, ApiUsageMeter } from './api-usage-meter.service.js';

const ATELIER_NORD = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const GITLAB_TOKEN = '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d71';
const SCRIPT_TOKEN = '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d72';

/** A meter whose publisher and monitor are mocks, with sequential ids and the fake clock. */
function fixture() {
  const published: ApiUsageRecord[] = [];
  const publish = vi.fn((record: ApiUsageRecord): Promise<void> => {
    published.push(record);
    return Promise.resolve();
  });
  const monitor = {
    windowDropped: vi.fn<ApiUsageMonitor['windowDropped']>(),
    publishingFailed: vi.fn<ApiUsageMonitor['publishingFailed']>(),
    publishingRecovered: vi.fn<ApiUsageMonitor['publishingRecovered']>(),
    windowsAbandoned: vi.fn<ApiUsageMonitor['windowsAbandoned']>(),
  };
  let sequence = 0;
  const meter = new ApiUsageMeter(
    { publish },
    monitor,
    () => Date.now(),
    () => {
      sequence += 1;
      return `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`;
    },
  );
  return { meter, publish, published, monitor };
}

describe('ApiUsageMeter', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-02T09:14:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('aggregates the calls of one token into one window of at most a minute', async () => {
    const f = fixture();
    for (let call = 0; call < 42; call += 1) {
      f.meter.record({ organizationId: ATELIER_NORD, apiTokenId: GITLAB_TOKEN });
      vi.advanceTimersByTime(1000);
    }
    f.meter.record({ organizationId: ATELIER_NORD, apiTokenId: SCRIPT_TOKEN });
    expect(f.meter.openWindows).toBe(2);

    vi.setSystemTime(new Date('2026-12-02T09:15:00.120Z'));
    f.meter.closeDueWindows();
    await f.meter.publishPending();

    expect(f.published).toEqual([
      {
        id: '00000000-0000-4000-8000-000000000001',
        occurredAt: '2026-12-02T09:15:00.120Z',
        organizationId: ATELIER_NORD,
        apiTokenId: GITLAB_TOKEN,
        windowStart: '2026-12-02T09:14:00.000Z',
        windowEnd: '2026-12-02T09:15:00.000Z',
        calls: 42,
      },
    ]);
    expect(f.meter.openWindows).toBe(1);
    expect(f.meter.pendingWindows).toBe(0);
  });

  it('closes a window at midnight UTC so that the calls of the next month start a new one', async () => {
    vi.setSystemTime(new Date('2026-12-31T23:59:30.000Z'));
    const f = fixture();
    for (let call = 0; call < 7; call += 1) {
      f.meter.record({ organizationId: ATELIER_NORD, apiTokenId: GITLAB_TOKEN });
    }
    vi.setSystemTime(new Date('2027-01-01T00:00:00.080Z'));
    f.meter.record({ organizationId: ATELIER_NORD, apiTokenId: GITLAB_TOKEN });
    await f.meter.publishPending();

    expect(f.published).toEqual([
      expect.objectContaining({
        occurredAt: '2027-01-01T00:00:00.080Z',
        windowStart: '2026-12-31T23:59:30.000Z',
        windowEnd: '2027-01-01T00:00:00.000Z',
        calls: 7,
      }),
    ]);
    expect(f.meter.openWindows).toBe(1);

    await f.meter.flush(1000);
    expect(f.published[1]).toMatchObject({
      windowStart: '2027-01-01T00:00:00.080Z',
      windowEnd: '2027-01-01T00:00:00.081Z',
      calls: 1,
    });
  });

  it('retries a window JetStream did not acknowledge with the same id, and reports the outage once', async () => {
    const f = fixture();
    f.publish
      .mockRejectedValueOnce(new Error('timeout'))
      .mockRejectedValueOnce(new Error('timeout'));
    f.meter.record({ organizationId: ATELIER_NORD, apiTokenId: GITLAB_TOKEN });
    vi.advanceTimersByTime(60_000);
    f.meter.closeDueWindows();

    await f.meter.publishPending();
    await f.meter.publishPending();
    expect(f.meter.pendingWindows).toBe(1);
    await f.meter.publishPending();

    const ids = f.publish.mock.calls.map(([record]) => record.id);
    expect(ids).toEqual([ids[0], ids[0], ids[0]]);
    expect(f.meter.pendingWindows).toBe(0);
    expect(f.monitor.publishingFailed).toHaveBeenCalledExactlyOnceWith(1);
    expect(f.monitor.publishingRecovered).toHaveBeenCalledExactlyOnceWith(0);
  });

  it('never sends a window twice at the same time', async () => {
    const f = fixture();
    let acknowledge: () => void = () => undefined;
    f.publish.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          acknowledge = resolve;
        }),
    );
    f.meter.record({ organizationId: ATELIER_NORD, apiTokenId: GITLAB_TOKEN });
    vi.advanceTimersByTime(60_000);
    f.meter.closeDueWindows();

    const first = f.meter.publishPending();
    const second = f.meter.publishPending();
    acknowledge();
    await Promise.all([first, second]);

    expect(f.publish).toHaveBeenCalledTimes(1);
    expect(f.meter.pendingWindows).toBe(0);
  });

  it('keeps at most 60 pending windows and drops the oldest with its call count', async () => {
    const f = fixture();
    f.publish.mockRejectedValue(new Error('no responders'));
    for (let window = 0; window <= API_USAGE_MAX_PENDING_WINDOWS; window += 1) {
      for (let call = 0; call <= window; call += 1) {
        f.meter.record({ organizationId: ATELIER_NORD, apiTokenId: GITLAB_TOKEN });
      }
      vi.advanceTimersByTime(60_000);
      f.meter.closeDueWindows();
    }

    expect(f.meter.pendingWindows).toBe(API_USAGE_MAX_PENDING_WINDOWS);
    expect(f.monitor.windowDropped).toHaveBeenCalledExactlyOnceWith(1);

    f.publish.mockImplementation(() => Promise.resolve());
    await f.meter.publishPending();
    const sent = f.publish.mock.calls.map(([record]) => record.calls);
    expect(sent).toEqual(Array.from({ length: 60 }, (_value, index) => index + 2));
  });

  it('flushes the open and pending windows on shutdown', async () => {
    const f = fixture();
    f.publish.mockRejectedValueOnce(new Error('timeout'));
    f.meter.record({ organizationId: ATELIER_NORD, apiTokenId: GITLAB_TOKEN });
    vi.advanceTimersByTime(60_000);
    f.meter.closeDueWindows();
    await f.meter.publishPending();
    vi.advanceTimersByTime(5_000);
    f.meter.record({ organizationId: ATELIER_NORD, apiTokenId: SCRIPT_TOKEN });
    f.meter.record({ organizationId: ATELIER_NORD, apiTokenId: SCRIPT_TOKEN });
    vi.advanceTimersByTime(10_000);

    const flushed = f.meter.flush(3000);
    await vi.runAllTimersAsync();
    await flushed;

    expect(f.published.map(({ apiTokenId, calls }) => ({ apiTokenId, calls }))).toEqual([
      { apiTokenId: GITLAB_TOKEN, calls: 1 },
      { apiTokenId: SCRIPT_TOKEN, calls: 2 },
    ]);
    expect(f.published[1]).toMatchObject({
      windowStart: '2026-12-02T09:15:05.000Z',
      windowEnd: '2026-12-02T09:15:15.000Z',
      occurredAt: '2026-12-02T09:15:15.000Z',
    });
    expect(f.meter.openWindows).toBe(0);
    expect(f.meter.pendingWindows).toBe(0);
    expect(f.monitor.windowsAbandoned).not.toHaveBeenCalled();
  });

  it('gives up on shutdown once the budget runs out and reports the abandoned calls', async () => {
    const f = fixture();
    f.publish.mockRejectedValue(new Error('no responders'));
    for (let call = 0; call < 3; call += 1) {
      f.meter.record({ organizationId: ATELIER_NORD, apiTokenId: GITLAB_TOKEN });
    }

    const flushed = f.meter.flush(1000);
    await vi.advanceTimersByTimeAsync(1500);
    await flushed;

    expect(f.publish.mock.calls.length).toBeGreaterThan(1);
    expect(new Set(f.publish.mock.calls.map(([record]) => record.id)).size).toBe(1);
    expect(f.monitor.windowsAbandoned).toHaveBeenCalledExactlyOnceWith(1, 3);
  });

  it('stops waiting on shutdown for a publication that hangs past the budget', async () => {
    const f = fixture();
    f.publish.mockImplementation(() => new Promise<void>(() => undefined));
    f.meter.record({ organizationId: ATELIER_NORD, apiTokenId: GITLAB_TOKEN });

    const flushed = f.meter.flush(3000);
    await vi.advanceTimersByTimeAsync(3000);
    await flushed;

    expect(f.publish).toHaveBeenCalledTimes(1);
    expect(f.monitor.windowsAbandoned).toHaveBeenCalledExactlyOnceWith(1, 1);
  });
});
