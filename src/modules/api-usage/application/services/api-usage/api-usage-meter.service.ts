import type { ApiCall } from '../../models/api-usage/api-call.model.js';
import type { ApiUsageRecord } from '../../models/api-usage/api-usage-record.model.js';
import type { ApiUsageMonitor } from '../../ports/outbound/logging/api-usage/api-usage-monitor.port.js';
import type { ApiUsagePublisher } from '../../ports/outbound/messaging/api-usage/api-usage-publisher.port.js';

/** Longest window, in milliseconds: one minute. */
export const API_USAGE_WINDOW_MS: number = 60_000;

/**
 * Most windows whose publication failed that an instance keeps for a later attempt: the pending
 * windows of the contract, those still waiting for a successful publication.
 */
export const API_USAGE_MAX_FAILED_WINDOWS: number = 60;

/** Most publications in progress at once. */
export const API_USAGE_PUBLISH_CONCURRENCY: number = 16;

/** Pause between two flush passes that left failed windows, in milliseconds. */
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
interface ClosedWindow {
  // #region Properties
  /** The record, whose `id` every attempt reuses. */
  readonly record: ApiUsageRecord;

  /** Whether an attempt is in progress: a window is never sent twice at the same time. */
  inFlight: boolean;

  /** Whether its last attempt failed: only such windows count toward the cap. */
  failed: boolean;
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
 * - A closed window gets an `id` drawn once. Every closed window is published, oldest first, at
 *   most `API_USAGE_PUBLISH_CONCURRENCY` at a time, and each attempt reuses its `id`, which is
 *   also the JetStream message id, until JetStream acknowledges it. A broker that is unreachable,
 *   or not connected yet, is a failed attempt like any other.
 * - Only the windows whose attempt failed are capped: at most `API_USAGE_MAX_FAILED_WINDOWS`
 *   wait for a later attempt, the pending windows of the contract. Beyond, the oldest failed
 *   window is dropped and its call count reported to the monitor. Many windows closing at once
 *   (a month boundary, a busy instance, a shutdown) are therefore all published while the broker
 *   answers. A crash loses every unacknowledged window, and `flush` gives them a bounded time on
 *   shutdown, so the count Billing receives is a lower bound, as the contract states.
 *
 * Nothing here throws to a caller that records a call: metering never fails a request.
 */
export class ApiUsageMeter {
  // #region Properties
  /** The windows still counting, by organization and token. */
  private readonly open: Map<string, OpenWindow> = new Map<string, OpenWindow>();

  /** The closed windows not yet acknowledged, oldest first. */
  private readonly closed: ClosedWindow[] = [];

  /** The publication pass in progress, if any: one pass at a time bounds the concurrency. */
  private pass: Promise<void> | undefined;

  /** Whether the last publication failed, so that an outage is reported once. */
  private failing: boolean = false;

  /** Number of windows still counting calls. */
  public get openWindows(): number {
    return this.open.size;
  }

  /** Number of closed windows not yet acknowledged, failed or not attempted yet. */
  public get pendingWindows(): number {
    return this.closed.length;
  }

  /** Number of closed windows whose last attempt failed. */
  public get failedWindows(): number {
    return this.closed.filter((window) => window.failed).length;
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

  /** Closes every window whose end has passed. */
  public closeDueWindows(): void {
    const now = this.clock();
    for (const [key, window] of this.open) {
      if (now >= window.end) {
        this.close(key, window, now);
      }
    }
  }

  /**
   * Publishes every closed window once, oldest first, at most `API_USAGE_PUBLISH_CONCURRENCY` at
   * a time. While a pass runs, a call joins it; windows closed meanwhile wait for the next pass.
   * An acknowledged window is forgotten; a failed one stays, with its `id`, within the cap.
   *
   * @returns {Promise<void>} Resolves once the pass settles; never rejects.
   */
  public publishPending(): Promise<void> {
    this.pass ??= this.runPass().finally(() => {
      this.pass = undefined;
    });
    return this.pass;
  }

  /**
   * Closes every window, the ones still counting included, and publishes the closed windows
   * until all are acknowledged or the budget runs out. A window closed early ends at the current
   * instant. What is still unacknowledged at the end is reported as abandoned.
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
    while (this.closed.length > 0 && this.clock() < deadline) {
      const settled = await Promise.race([
        this.publishPending().then(() => true),
        pause(deadline - this.clock()).then(() => false),
      ]);
      if (settled && this.closed.length > 0) {
        await pause(Math.min(FLUSH_RETRY_PAUSE_MS, Math.max(0, deadline - this.clock())));
      }
    }
    if (this.closed.length > 0) {
      const calls = this.closed.reduce((sum, window) => sum + window.record.calls, 0);
      this.monitor.windowsAbandoned(this.closed.length, calls);
    }
  }

  /** Turns an open window into a closed record waiting for its publication. */
  private close(key: string, window: OpenWindow, now: number): void {
    this.open.delete(key);
    const end = Math.min(window.end, Math.max(now, window.start + 1));
    this.closed.push({
      record: {
        id: this.newId(),
        occurredAt: new Date(Math.max(now, end)).toISOString(),
        organizationId: window.organizationId,
        apiTokenId: window.apiTokenId,
        windowStart: new Date(window.start).toISOString(),
        windowEnd: new Date(end).toISOString(),
        calls: window.calls,
      },
      inFlight: false,
      failed: false,
    });
  }

  /** Publishes the windows closed before the pass started, with a bounded number of workers. */
  private async runPass(): Promise<void> {
    const batch = this.closed.filter((window) => !window.inFlight);
    let next = 0;
    const worker = async (): Promise<void> => {
      while (next < batch.length) {
        const window = batch[next];
        next += 1;
        if (window !== undefined && this.closed.includes(window)) {
          await this.attempt(window);
        }
      }
    };
    const workers = Math.min(API_USAGE_PUBLISH_CONCURRENCY, batch.length);
    await Promise.all(Array.from({ length: workers }, worker));
  }

  /**
   * Publishes one closed window once. On success it is forgotten; on failure it is marked failed
   * for a later attempt with the same `id`, and the cap of failed windows is enforced.
   */
  private async attempt(window: ClosedWindow): Promise<void> {
    window.inFlight = true;
    let acknowledged: boolean;
    try {
      await this.publisher.publish(window.record);
      acknowledged = true;
    } catch {
      acknowledged = false;
    }
    window.inFlight = false;
    if (acknowledged) {
      const index = this.closed.indexOf(window);
      if (index >= 0) {
        this.closed.splice(index, 1);
      }
      if (this.failing) {
        this.failing = false;
        this.monitor.publishingRecovered(this.failedWindows);
      }
      return;
    }
    window.failed = true;
    this.dropBeyondCap();
    if (!this.failing) {
      this.failing = true;
      this.monitor.publishingFailed(this.failedWindows);
    }
  }

  /** Drops the oldest failed windows beyond `API_USAGE_MAX_FAILED_WINDOWS`, reporting each. */
  private dropBeyondCap(): void {
    let excess = this.failedWindows - API_USAGE_MAX_FAILED_WINDOWS;
    for (let index = 0; excess > 0 && index < this.closed.length;) {
      const window = this.closed[index];
      if (window?.failed === true && !window.inFlight) {
        this.closed.splice(index, 1);
        excess -= 1;
        this.monitor.windowDropped(window.record.calls);
      } else {
        index += 1;
      }
    }
  }
  // #endregion
}

/** Resolves after a delay, without keeping the process alive. */
function pause(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms).unref();
  });
}
