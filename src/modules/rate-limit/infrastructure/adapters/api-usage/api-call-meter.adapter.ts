import type { RecordApiCall } from '../../../../api-usage/public/api-usage/record-api-call.js';
import type { ApiCallMeter } from '../../../application/ports/outbound/usage/api-calls/api-call-meter.port.js';

/**
 * Function createApiCallMeterAdapter
 *
 * @description
 * Binds the local port to the operation the `api-usage` capability publishes for it.
 *
 * @param {RecordApiCall} record - Counts one call of a personal API token.
 * @returns {ApiCallMeter} Local adapter for the capability.
 */
export function createApiCallMeterAdapter(record: RecordApiCall): ApiCallMeter {
  return {
    count: (organizationId: string, apiTokenId: string): void => {
      record.execute({ organizationId, apiTokenId });
    },
  };
}
