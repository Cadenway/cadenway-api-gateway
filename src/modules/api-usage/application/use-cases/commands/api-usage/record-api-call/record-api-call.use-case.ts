import type { ApiUsageMeter } from '../../../../services/api-usage/api-usage-meter.service.js';
import type { RecordApiCallInput } from './record-api-call.input.js';

/**
 * Class RecordApiCall
 *
 * @description
 * Counts one call of a personal API token for the monthly API allowance of its organization.
 * The count is kept in memory and published later; recording is synchronous, never waits for
 * the broker and never fails the request. With metering off (`API_USAGE_METERING_ENABLED`
 * unset or `false`) there is no meter and nothing is counted.
 */
export class RecordApiCall {
  // #region Constructor
  /**
   * Binds the meter of the instance.
   *
   * @param {ApiUsageMeter | null} meter - The meter, or `null` while metering is off.
   */
  public constructor(private readonly meter: ApiUsageMeter | null) {}
  // #endregion

  // #region Methods
  /**
   * Counts the call.
   *
   * @param {RecordApiCallInput} input - Organization and token of the call.
   */
  public execute(input: RecordApiCallInput): void {
    this.meter?.record(input);
  }
  // #endregion
}
