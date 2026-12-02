import type { FactoryProvider } from '@nestjs/common';

import { RecordApiCall } from '../../../../../api-usage/public/api-usage/record-api-call.js';
import type { ApiCallMeter } from '../../../../application/ports/outbound/usage/api-calls/api-call-meter.port.js';
import { createApiCallMeterAdapter } from '../../../../infrastructure/adapters/api-usage/api-call-meter.adapter.js';
import { API_CALL_METER } from '../../../tokens/requests/api-call-meter.token.js';

/**
 * Constant apiCallMeterProvider
 *
 * @description
 * Binds the meter of the admitted API token calls to the operation of `api-usage`.
 *
 * @type {FactoryProvider<ApiCallMeter>}
 */
export const apiCallMeterProvider: FactoryProvider<ApiCallMeter> = {
  provide: API_CALL_METER,
  inject: [RecordApiCall],
  useFactory: createApiCallMeterAdapter,
};
