import type { ApiCallMeter } from '../../../../ports/outbound/usage/api-calls/api-call-meter.port.js';
import type { MeterApiCallInput } from './meter-api-call.input.js';

/**
 * Class MeterApiCall
 *
 * @description
 * Counts a request of a personal API token, once the per-minute rate limit admitted it, for the
 * monthly API allowance of its organization (`apiCalls` of `getBillingUsage`). Sessions, refused
 * credentials and refused requests never reach it.
 */
export class MeterApiCall {
  // #region Constructor
  /**
   * Binds the meter port.
   *
   * @param {ApiCallMeter} meter - Counts the calls for the monthly allowance.
   */
  public constructor(private readonly meter: ApiCallMeter) {}
  // #endregion

  // #region Methods
  /**
   * Counts the call.
   *
   * @param {MeterApiCallInput} input - Organization and token of the admitted request.
   */
  public execute(input: MeterApiCallInput): void {
    this.meter.count(input.organizationId, input.apiTokenId);
  }
  // #endregion
}
