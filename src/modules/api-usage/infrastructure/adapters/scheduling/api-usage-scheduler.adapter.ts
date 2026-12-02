import type { OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';

import type { FlushApiUsage } from '../../../application/use-cases/commands/api-usage/flush-api-usage/flush-api-usage.use-case.js';
import type { PublishApiUsage } from '../../../application/use-cases/commands/api-usage/publish-api-usage/publish-api-usage.use-case.js';

/** Period of the metering passes, in milliseconds: a window closes at most this late. */
export const API_USAGE_PASS_INTERVAL_MS: number = 1000;

/**
 * Longest wait for the acknowledgements on shutdown, in milliseconds. It starts once the HTTP
 * server is closed (`onApplicationShutdown` runs after Nest closes it, and before the global
 * `MessagingModule` drains its connection) and keeps the stop well inside the grace period the
 * deployment gives a container, with the three seconds of `SHUTDOWN_DELAY_MS`.
 */
export const API_USAGE_FLUSH_BUDGET_MS: number = 3000;

/**
 * Class ApiUsageScheduler
 *
 * @description
 * Drives the meter of the instance while metering is on: a pass every
 * `API_USAGE_PASS_INTERVAL_MS` closes the windows that ended and publishes the pending ones, and
 * the shutdown flushes everything within `API_USAGE_FLUSH_BUDGET_MS`. The timer does not keep the
 * process alive. A pass never rejects, so the timer never raises.
 */
export class ApiUsageScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  // #region Properties
  /** The timer of the passes, while running. */
  private timer: NodeJS.Timeout | undefined;
  // #endregion

  // #region Constructor
  /**
   * Binds the periodic pass and the final flush.
   *
   * @param {PublishApiUsage} publish - The periodic pass.
   * @param {FlushApiUsage} flush - The final flush.
   */
  public constructor(
    private readonly publish: PublishApiUsage,
    private readonly flush: FlushApiUsage,
  ) {}
  // #endregion

  // #region Methods
  /** Starts the passes once the application is ready. */
  public onApplicationBootstrap(): void {
    this.timer ??= setInterval(() => {
      void this.publish.execute();
    }, API_USAGE_PASS_INTERVAL_MS).unref();
  }

  /** Stops the passes and flushes the windows within the budget. */
  public async onApplicationShutdown(): Promise<void> {
    if (this.timer !== undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    await this.flush.execute(API_USAGE_FLUSH_BUDGET_MS);
  }
  // #endregion
}
