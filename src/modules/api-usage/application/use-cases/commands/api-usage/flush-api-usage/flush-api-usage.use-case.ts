import type { ApiUsageMeter } from '../../../../services/api-usage/api-usage-meter.service.js';

/**
 * Class FlushApiUsage
 *
 * @description
 * The last pass of the metering when the instance stops: closes every window, the ones still
 * counting included, and publishes the pending windows within a bounded time. What JetStream has
 * not acknowledged by then is lost and reported as abandoned, with its call count only.
 */
export class FlushApiUsage {
  // #region Constructor
  /**
   * Binds the meter of the instance.
   *
   * @param {ApiUsageMeter} meter - The meter.
   */
  public constructor(private readonly meter: ApiUsageMeter) {}
  // #endregion

  // #region Methods
  /**
   * Runs the flush.
   *
   * @param {number} budgetMs - Longest wait for the acknowledgements, in milliseconds.
   * @returns {Promise<void>} Resolves once everything is acknowledged or the budget ran out.
   */
  public execute(budgetMs: number): Promise<void> {
    return this.meter.flush(budgetMs);
  }
  // #endregion
}
