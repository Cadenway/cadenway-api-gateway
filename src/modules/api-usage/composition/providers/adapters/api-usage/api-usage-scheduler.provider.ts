import type { FactoryProvider } from '@nestjs/common';

import type { ApiUsageMeter } from '../../../../application/services/api-usage/api-usage-meter.service.js';
import { FlushApiUsage } from '../../../../application/use-cases/commands/api-usage/flush-api-usage/flush-api-usage.use-case.js';
import { PublishApiUsage } from '../../../../application/use-cases/commands/api-usage/publish-api-usage/publish-api-usage.use-case.js';
import { ApiUsageScheduler } from '../../../../infrastructure/adapters/scheduling/api-usage-scheduler.adapter.js';
import { API_USAGE_METER } from '../../../tokens/api-usage/api-usage-meter.token.js';
import { API_USAGE_SCHEDULER } from '../../../tokens/api-usage/api-usage-scheduler.token.js';

/**
 * Constant apiUsageSchedulerProvider
 *
 * @description
 * Drives the meter of the instance with its periodic pass and its shutdown flush; `null`, with
 * no timer and no shutdown work, while metering is off. Nest calls the lifecycle hooks of the
 * instance this factory returns.
 *
 * @type {FactoryProvider<ApiUsageScheduler | null>}
 */
export const apiUsageSchedulerProvider: FactoryProvider<ApiUsageScheduler | null> = {
  provide: API_USAGE_SCHEDULER,
  inject: [API_USAGE_METER],
  useFactory: (meter: ApiUsageMeter | null): ApiUsageScheduler | null =>
    meter === null
      ? null
      : new ApiUsageScheduler(new PublishApiUsage(meter), new FlushApiUsage(meter)),
};
