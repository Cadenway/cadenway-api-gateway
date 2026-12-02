import type { OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';

import type { FlushApiUsage } from '../../../application/use-cases/commands/api-usage/flush-api-usage/flush-api-usage.use-case.js';
import type { PublishApiUsage } from '../../../application/use-cases/commands/api-usage/publish-api-usage/publish-api-usage.use-case.js';

/** Period of the metering passes, in milliseconds: a window closes at most this late. */
export const API_USAGE_PASS_INTERVAL_MS: number = 1000;

/**
 * Longest wait for the acknowledgements on shutdown, in milliseconds. It starts once the HTTP
 * server is closed (`onApplicationShutdown` runs after Nest closes it) and keeps the stop well
 * inside the grace period the deployment gives a container, with the three seconds of
 * `SHUTDOWN_DELAY_MS`.
 */
export const API_USAGE_FLUSH_BUDGET_MS: number = 3000;

/** The broker connection the scheduler opens and closes with the application. */
export interface ApiUsageConnection {
  // #region Properties
  /** Whether the connection is open. */
  readonly connected: boolean;
  // #endregion

  // #region Methods
  /** Starts opening the connection, without waiting for it. */
  start(): void;

  /** Stops opening and drains the connection. */
  stop(): Promise<void>;
  // #endregion
}

/**
 * Class ApiUsageScheduler
 *
 * @description
 * Drives the meter of the instance while metering is on. Once the application started, it starts
 * opening the broker connection in the background (the HTTP server never waits for NATS) and
 * runs a pass every `API_USAGE_PASS_INTERVAL_MS`, which closes the windows that ended and
 * publishes the closed ones. On shutdown it stops the passes, flushes everything within
 * `API_USAGE_FLUSH_BUDGET_MS` (at once when the connection is not open: nothing could be
 * acknowledged), then drains the connection. The timer does not keep the process alive, and a
 * pass never rejects.
 */
export class ApiUsageScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  // #region Properties
  /** The timer of the passes, while running. */
  private timer: NodeJS.Timeout | undefined;
  // #endregion

  // #region Constructor
  /**
   * Binds the periodic pass, the final flush and the broker connection.
   *
   * @param {PublishApiUsage} publish - The periodic pass.
   * @param {FlushApiUsage} flush - The final flush.
   * @param {ApiUsageConnection} connection - The broker connection.
   */
  public constructor(
    private readonly publish: PublishApiUsage,
    private readonly flush: FlushApiUsage,
    private readonly connection: ApiUsageConnection,
  ) {}
  // #endregion

  // #region Methods
  /** Starts the connection and the passes once the application is ready. */
  public onApplicationBootstrap(): void {
    this.connection.start();
    this.timer ??= setInterval(() => {
      void this.publish.execute();
    }, API_USAGE_PASS_INTERVAL_MS).unref();
  }

  /** Stops the passes, flushes the windows within the budget and drains the connection. */
  public async onApplicationShutdown(): Promise<void> {
    if (this.timer !== undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    await this.flush.execute(this.connection.connected ? API_USAGE_FLUSH_BUDGET_MS : 0);
    await this.connection.stop();
  }
  // #endregion
}
