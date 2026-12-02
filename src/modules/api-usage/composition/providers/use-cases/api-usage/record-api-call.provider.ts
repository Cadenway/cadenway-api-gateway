import type { FactoryProvider } from '@nestjs/common';

import type { ApiUsageMeter } from '../../../../application/services/api-usage/api-usage-meter.service.js';
import { RecordApiCall } from '../../../../application/use-cases/commands/api-usage/record-api-call/record-api-call.use-case.js';
import { API_USAGE_METER } from '../../../tokens/api-usage/api-usage-meter.token.js';

/**
 * Constant recordApiCallProvider
 *
 * @description
 * Binds the use case to the meter of the instance, `null` while metering is off.
 *
 * @type {FactoryProvider<RecordApiCall>}
 */
export const recordApiCallProvider: FactoryProvider<RecordApiCall> = {
  provide: RecordApiCall,
  inject: [API_USAGE_METER],
  useFactory: (meter: ApiUsageMeter | null): RecordApiCall => new RecordApiCall(meter),
};
