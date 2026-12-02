import type { ApiCall } from '../../models/api-usage/api-call.model.js';
import type { ApiUsageRecord } from '../../models/api-usage/api-usage-record.model.js';
import type { ApiUsageMonitor } from '../../ports/outbound/logging/api-usage/api-usage-monitor.port.js';
import type { ApiUsagePublisher } from '../../ports/outbound/messaging/api-usage/api-usage-publisher.port.js';

/** Longest window, in milliseconds: one minute. */
export const API_USAGE_WINDOW_MS: number = 60_000;

/** Most closed windows an instance keeps until JetStream acknowledges them. */
export const API_USAGE_MAX_PENDING_WINDOWS: number = 60;

/** Pause between two flush rounds whose publications all failed at once, in milliseconds. */
const FLUSH_RETRY_PAUSE_MS = 250;

/** A window still counting the calls of one token. */
interface OpenWindow {
  // #region Properties
  /** Organization of the token. */
  readonly organizationId: string;

  /** Id of the token. */
  readonly apiTokenId: string;

  /** Instant of the first call, in epoch milliseconds, included. */
  readonly start: number;

  /** Latest end of the window, in epoch milliseconds, excluded. */
  readonly end: number;

  /** Calls counted so far. */
  calls: number;
  // #endregion
}

/** A closed window waiting for the acknowledgement of JetStream. */
interface PendingWindow {
  // #region Properties
  /** The record, whose `id` every attempt reuses. */
  readonly record: ApiUsageRecord;

  /** The attempt in progress, if any: a window is never sent twice at the same time. */
  attempt: Promise<boolean> | undefined;
  // #endregion
}

/**
 * Function nextUtcMonth
 *
 * @description
 * First instant of the UTC calendar month after the one of an instant.
 *
 * @param {number} instant - Epoch milliseconds.
 * @returns {number} Epoch milliseconds of the next month's first instant.
 */
function nextUtcMonth(instant: number): number {
  const date = new Date(instant);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
}

/**
 * Class ApiUsageMeter
 *
 * @description
 * Counts in memory the calls of each personal API token and publishes them, one record per
 * closed window, as `api-usage.recorded.v1` (`asyncapi/api-gateway.yaml`).
 *
 * - A window is keyed by organization and token. It starts at the first call and closes one
 *   minute later at the latest, and at the first instant of the next UTC month: a call at or
 *   after its end closes it and opens the next one, so a window never spans two months.
 * - A closed window becomes pending, with an `id` drawn once. Each publication of a pending
 *   window reuses that `id`, which is also the JetStream message id, until JetStream
 *   acknowledges it. At most one attempt per window runs at a time.
 * - At most `API_USAGE_MAX_PENDING_WINDOWS` windows stay pending: beyond, the oldest is dropped
 *   and its call count reported to the monitor. Pending windows live in memory only: a crash
 *   loses them, and `flush` gives them a bounded time on shutdown. The count Billing receives is
 *   therefore a lower bound, as the contract states.
 *
 * Nothing here throws to a caller that records a call: metering never fails a request.
 */
export class ApiUsageMeter {
  // #region Properties
  /** The windows still counting, by organization and token. */
  private readonly open: Map<string, OpenWindow> = new Map<string, OpenWindow>();

  /** The closed windows not yet acknowledged, oldest first. */
  private readonly pending: PendingWindow[] = [];

  /** Whether the last publication failed, so that an outage is reported once. */
  private failing: boolean = false;

  /** Number of windows still counting calls. */
  public get openWindows(): number {
    return this.open.size;
  }

  /** Number of closed windows waiting for an acknowledgement. */
  public get pendingWindows(): number {
    return this.pending.length;
  }
  // #endregion

  // #region Constructor
  /**
   * Binds the publisher, the monitor, the clock and the id source.
   *
   * @param {ApiUsagePublisher} publisher - Publishes one record to JetStream.
   * @param {ApiUsageMonitor} monitor - Receives the drops and the outages, as counts.
   * @param {() => number} clock - Current instant, in epoch milliseconds.
   * @param {() => string} newId - Draws a new UUID for a closed window.
   */
  public constructor(
    private readonly publisher: ApiUsagePublisher,
    private readonly monitor: ApiUsageMonitor,
    private readonly clock: () => number,
    private readonly newId: () => string,
  ) {}
  // #endregion

  // #region Methods
  /**
   * Counts one call of a token at the current instant.
   *
   * @param {ApiCall} call - Organization and token of the call.
   */
  public record(call: ApiCall): void {
    const now = this.clock();
    const key = `${call.organizationId}/${call.apiTokenId}`;
    let window = this.open.get(key);
    if (window !== undefined && now >= window.end) {
      this.close(key, window, now);
      window = undefined;
    }
    if (window === undefined) {
      window = {
        organizationId: call.organizationId,
        apiTokenId: call.apiTokenId,
        start: now,
        end: Math.min(now + API_USAGE_WINDOW_MS, nextUtcMonth(now)),
        calls: 0,
      };
      this.open.set(key, window);
    }
    window.calls += 1;
  }

  /** Closes every window whose end has passed, making it pending. */
  public closeDueWindows(): void {
    const now = this.clock();
    for (const [key, window] of this.open) {
      if (now >= window.end) {
        this.close(key, window, now);
      }
    }
  }

  /**
   * Starts a publication of every pending window that has none in progress, and waits for all
   * the attempts in progress to settle. An acknowledged window leaves the pending list; a failed
   * one stays, with its `id`, for the next call.
   *
   * @returns {Promise<void>} Resolves once the attempts settle; never rejects.
   */
  public async publishPending(): Promise<void> {
    const attempts: Promise<boolean>[] = [];
    for (const window of this.pending) {
      window.attempt ??= this.attempt(window);
      attempts.push(window.attempt);
    }
    await Promise.all(attempts);
  }

  /**
   * Closes every window, the ones still counting included, and publishes the pending windows
   * until all are acknowledged or the budget runs out. A window closed early ends at the current
   * instant. What is still pending at the end is reported as abandoned.
   *
   * @param {number} budgetMs - Longest wait, in milliseconds.
   * @returns {Promise<void>} Resolves once everything is acknowledged or the budget ran out.
   */
  public async flush(budgetMs: number): Promise<void> {
    const now = this.clock();
    for (const [key, window] of this.open) {
      this.close(key, window, now);
    }
    const deadline = now + budgetMs;
    while (this.pending.length > 0 && this.clock() < deadline) {
      const left = deadline - this.clock();
      const settled = await Promise.race([
        this.publishPending().then(() => true),
        pause(left).then(() => false),
      ]);
      if (settled && this.pending.length > 0) {
        await pause(Math.min(FLUSH_RETRY_PAUSE_MS, Math.max(0, deadline - this.clock())));
      }
    }
    if (this.pending.length > 0) {
      const calls = this.pending.reduce((sum, window) => sum + window.record.calls, 0);
      this.monitor.windowsAbandoned(this.pending.length, calls);
    }
  }

  /** Turns an open window into a pending record and enforces the pending cap. */
  private close(key: string, window: OpenWindow, now: number): void {
    this.open.delete(key);
    const end = Math.min(window.end, Math.max(now, window.start + 1));
    this.pending.push({
      record: {
        id: this.newId(),
        occurredAt: new Date(Math.max(now, end)).toISOString(),
        organizationId: window.organizationId,
        apiTokenId: window.apiTokenId,
        windowStart: new Date(window.start).toISOString(),
        windowEnd: new Date(end).toISOString(),
        calls: window.calls,
      },
      attempt: undefined,
    });
    while (this.pending.length > API_USAGE_MAX_PENDING_WINDOWS) {
      const dropped = this.pending.shift();
      if (dropped !== undefined) {
        this.monitor.windowDropped(dropped.record.calls);
      }
    }
  }

  /**
   * Publishes one pending window once. On success it leaves the pending list (if it was not
   * dropped meanwhile); on failure it stays for a later attempt with the same `id`.
   */
  private async attempt(window: PendingWindow): Promise<boolean> {
    let acknowledged: boolean;
    try {
      await this.publisher.publish(window.record);
      acknowledged = true;
    } catch {
      acknowledged = false;
    }
    window.attempt = undefined;
    if (acknowledged) {
      const index = this.pending.indexOf(window);
      if (index >= 0) {
        this.pending.splice(index, 1);
      }
      if (this.failing) {
        this.failing = false;
        this.monitor.publishingRecovered(this.pending.length);
      }
    } else if (!this.failing) {
      this.failing = true;
      this.monitor.publishingFailed(this.pending.length);
    }
    return acknowledged;
  }
  // #endregion
}

/** Resolves after a delay, without keeping the process alive. */
function pause(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms).unref();
  });
}
