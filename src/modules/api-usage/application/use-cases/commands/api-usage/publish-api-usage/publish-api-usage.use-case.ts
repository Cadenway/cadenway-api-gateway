import type { ApiUsageMeter } from '../../../../services/api-usage/api-usage-meter.service.js';

/**
 * Class PublishApiUsage
 *
 * @description
 * One periodic pass of the metering: closes the windows whose end has passed and publishes every
 * pending window, each with the `id` drawn when it closed. A window JetStream does not
 * acknowledge stays pending for the next pass.
 */
export class PublishApiUsage {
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
   * Runs the pass.
   *
   * @returns {Promise<void>} Resolves once the attempts of the pass settle; never rejects.
   */
  public execute(): Promise<void> {
    this.meter.closeDueWindows();
    return this.meter.publishPending();
  }
  // #endregion
}
