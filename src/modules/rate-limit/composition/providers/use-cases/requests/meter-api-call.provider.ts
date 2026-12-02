import type { FactoryProvider } from '@nestjs/common';

import type { ApiCallMeter } from '../../../../application/ports/outbound/usage/api-calls/api-call-meter.port.js';
import { MeterApiCall } from '../../../../application/use-cases/commands/requests/meter-api-call/meter-api-call.use-case.js';
import { API_CALL_METER } from '../../../tokens/requests/api-call-meter.token.js';

/**
 * Constant meterApiCallProvider
 *
 * @description
 * Binds the plain use case to the meter port in its owning module.
 *
 * @type {FactoryProvider<MeterApiCall>}
 */
export const meterApiCallProvider: FactoryProvider<MeterApiCall> = {
  provide: MeterApiCall,
  inject: [API_CALL_METER],
  useFactory: (meter: ApiCallMeter): MeterApiCall => new MeterApiCall(meter),
};
