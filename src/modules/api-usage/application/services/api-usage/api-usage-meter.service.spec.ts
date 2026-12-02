import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ApiUsageRecord } from '../../models/api-usage/api-usage-record.model.js';
import type { ApiUsageMonitor } from '../../ports/outbound/logging/api-usage/api-usage-monitor.port.js';
import {
  API_USAGE_MAX_FAILED_WINDOWS,
  API_USAGE_MAX_UNACKED_WINDOWS,
  API_USAGE_PUBLISH_CONCURRENCY,
  ApiUsageMeter,
} from './api-usage-meter.service.js';

const ATELIER_NORD = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const GITLAB_TOKEN = '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d71';
const SCRIPT_TOKEN = '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d72';

/** The id of the n-th token of a busy organization. */
function tokenId(index: number): string {
  return `019a7005-6f7a-7b8c-9d0e-${String(index).padStart(12, '0')}`;
}

/**
 * A meter whose publisher is a healthy fake broker that acknowledges after a few milliseconds
 * (and records its highest concurrency), with a mock monitor, sequential ids and the fake clock.
 */
function fixture() {
  const published: ApiUsageRecord[] = [];
  let inFlight = 0;
  let highestInFlight = 0;
  const publish = vi.fn(async (record: ApiUsageRecord): Promise<void> => {
    inFlight += 1;
    highestInFlight = Math.max(highestInFlight, inFlight);
    try {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 5);
      });
      published.push(record);
    } finally {
      inFlight -= 1;
    }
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
  return { meter, publish, published, monitor, highestInFlight: () => highestInFlight };
}

/** Runs a publication pass to its end under the fake timers. */
async function settle(pass: Promise<void>): Promise<void> {
  await vi.runAllTimersAsync();
  await pass;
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
    await settle(f.meter.publishPending());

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
    await settle(f.meter.publishPending());

    expect(f.published).toEqual([
      expect.objectContaining({
        occurredAt: '2027-01-01T00:00:00.080Z',
        windowStart: '2026-12-31T23:59:30.000Z',
        windowEnd: '2027-01-01T00:00:00.000Z',
        calls: 7,
      }),
    ]);
    expect(f.meter.openWindows).toBe(1);
    expect(f.published[0]?.windowStart.startsWith('2026-12')).toBe(true);
  });

  it('publishes all 200 windows closing at a month boundary with a healthy broker, 16 at a time at most', async () => {
    vi.setSystemTime(new Date('2026-12-31T23:59:10.000Z'));
    const f = fixture();
    for (let token = 0; token < 200; token += 1) {
      f.meter.record({ organizationId: ATELIER_NORD, apiTokenId: tokenId(token) });
    }
    vi.setSystemTime(new Date('2027-01-01T00:00:00.000Z'));
    f.meter.closeDueWindows();
    expect(f.meter.pendingWindows).toBe(200);

    await settle(f.meter.publishPending());

    expect(f.published).toHaveLength(200);
    expect(new Set(f.published.map(({ apiTokenId }) => apiTokenId)).size).toBe(200);
    expect(f.published.every(({ windowEnd }) => windowEnd === '2027-01-01T00:00:00.000Z')).toBe(
      true,
    );
    expect(f.highestInFlight()).toBe(API_USAGE_PUBLISH_CONCURRENCY);
    expect(f.meter.pendingWindows).toBe(0);
    expect(f.monitor.windowDropped).not.toHaveBeenCalled();
  });

  it('retries a window JetStream did not acknowledge with the same id, and reports the outage once', async () => {
    const f = fixture();
    f.publish
      .mockRejectedValueOnce(new Error('timeout'))
      .mockRejectedValueOnce(new Error('timeout'));
    f.meter.record({ organizationId: ATELIER_NORD, apiTokenId: GITLAB_TOKEN });
    vi.advanceTimersByTime(60_000);
    f.meter.closeDueWindows();

    await settle(f.meter.publishPending());
    await settle(f.meter.publishPending());
    expect(f.meter.failedWindows).toBe(1);
    await settle(f.meter.publishPending());

    const ids = f.publish.mock.calls.map(([record]) => record.id);
    expect(ids).toEqual([ids[0], ids[0], ids[0]]);
    expect(f.meter.pendingWindows).toBe(0);
    expect(f.monitor.publishingFailed).toHaveBeenCalledExactlyOnceWith(1);
    expect(f.monitor.publishingRecovered).toHaveBeenCalledExactlyOnceWith(0);
  });

  it('never sends a window twice at the same time', async () => {
    const f = fixture();
    f.meter.record({ organizationId: ATELIER_NORD, apiTokenId: GITLAB_TOKEN });
    vi.advanceTimersByTime(60_000);
    f.meter.closeDueWindows();

    const first = f.meter.publishPending();
    const second = f.meter.publishPending();
    await settle(Promise.all([first, second]).then(() => undefined));

    expect(f.publish).toHaveBeenCalledTimes(1);
    expect(f.meter.pendingWindows).toBe(0);
  });

  it('keeps at most 60 failed windows during an outage and drops the oldest with its call count', async () => {
    const f = fixture();
    f.publish.mockRejectedValue(new Error('no responders'));
    for (let token = 0; token < 70; token += 1) {
      for (let call = 0; call <= token; call += 1) {
        f.meter.record({ organizationId: ATELIER_NORD, apiTokenId: tokenId(token) });
      }
    }
    vi.advanceTimersByTime(60_000);
    f.meter.closeDueWindows();
    await settle(f.meter.publishPending());

    expect(f.meter.failedWindows).toBe(API_USAGE_MAX_FAILED_WINDOWS);
    expect(f.meter.pendingWindows).toBe(API_USAGE_MAX_FAILED_WINDOWS);
    expect(f.monitor.windowDropped.mock.calls.map(([calls]) => calls)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);

    f.publish.mockImplementation(() => Promise.resolve());
    await settle(f.meter.publishPending());
    expect(f.meter.pendingWindows).toBe(0);
  });

  it('bounds every unacknowledged window when they close faster than a slow broker acknowledges', async () => {
    const f = fixture();
    const published: string[] = [];
    f.publish.mockImplementation(async (record: ApiUsageRecord): Promise<void> => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 10_000);
      });
      published.push(record.id);
    });
    let highestPending = 0;
    const rounds = 8;
    const windowsPerRound = 1000;
    for (let round = 0; round < rounds; round += 1) {
      for (let token = 0; token < windowsPerRound; token += 1) {
        f.meter.record({
          organizationId: ATELIER_NORD,
          apiTokenId: tokenId(round * windowsPerRound + token),
        });
      }
      vi.advanceTimersByTime(60_000);
      f.meter.closeDueWindows();
      highestPending = Math.max(highestPending, f.meter.pendingWindows);
      void f.meter.publishPending();
      await vi.advanceTimersByTimeAsync(60_000);
      highestPending = Math.max(highestPending, f.meter.pendingWindows);
    }

    const total = rounds * windowsPerRound;
    const dropped = f.monitor.windowDropped.mock.calls.length;
    expect(highestPending).toBe(API_USAGE_MAX_UNACKED_WINDOWS);
    expect(dropped).toBeGreaterThan(0);
    expect(published.length + dropped + f.meter.pendingWindows).toBe(total);
    expect(f.monitor.windowDropped.mock.calls.every(([calls]) => calls === 1)).toBe(true);
    expect(f.meter.failedWindows).toBe(0);
  });

  it('flushes 200 open windows on shutdown within the budget with a healthy broker', async () => {
    const f = fixture();
    for (let token = 0; token < 200; token += 1) {
      f.meter.record({ organizationId: ATELIER_NORD, apiTokenId: tokenId(token) });
    }
    vi.advanceTimersByTime(10_000);

    const flushed = f.meter.flush(3000);
    await vi.advanceTimersByTimeAsync(3000);
    await flushed;

    expect(f.published).toHaveLength(200);
    expect(f.published[0]).toMatchObject({
      windowStart: '2026-12-02T09:14:00.000Z',
      windowEnd: '2026-12-02T09:14:10.000Z',
      occurredAt: '2026-12-02T09:14:10.000Z',
    });
    expect(f.meter.openWindows).toBe(0);
    expect(f.meter.pendingWindows).toBe(0);
    expect(f.monitor.windowsAbandoned).not.toHaveBeenCalled();
  });

  it('flushes a failed window again with its id along with the open ones', async () => {
    const f = fixture();
    f.publish.mockRejectedValueOnce(new Error('timeout'));
    f.meter.record({ organizationId: ATELIER_NORD, apiTokenId: GITLAB_TOKEN });
    vi.advanceTimersByTime(60_000);
    f.meter.closeDueWindows();
    await settle(f.meter.publishPending());
    f.meter.record({ organizationId: ATELIER_NORD, apiTokenId: SCRIPT_TOKEN });
    f.meter.record({ organizationId: ATELIER_NORD, apiTokenId: SCRIPT_TOKEN });

    const flushed = f.meter.flush(3000);
    await vi.advanceTimersByTimeAsync(3000);
    await flushed;

    expect(f.published.map(({ apiTokenId, calls }) => ({ apiTokenId, calls }))).toEqual([
      { apiTokenId: GITLAB_TOKEN, calls: 1 },
      { apiTokenId: SCRIPT_TOKEN, calls: 2 },
    ]);
    expect(f.published[0]?.id).toBe(f.publish.mock.calls[0]?.[0].id);
    expect(f.meter.pendingWindows).toBe(0);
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
