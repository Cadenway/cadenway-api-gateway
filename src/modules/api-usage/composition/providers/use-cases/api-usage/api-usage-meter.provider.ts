import { randomUUID } from 'node:crypto';

import type { FactoryProvider } from '@nestjs/common';

import { ApiUsageMeter } from '../../../../application/services/api-usage/api-usage-meter.service.js';
import { createApiUsageMonitorAdapter } from '../../../../infrastructure/adapters/logging/api-usage-monitor.adapter.js';
import type { BackgroundEventPublisher } from '../../../../infrastructure/adapters/nats/background-event-publisher.adapter.js';
import { createApiUsagePublisherAdapter } from '../../../../infrastructure/adapters/nats/api-usage-publisher.adapter.js';
import { API_USAGE_EVENT_PUBLISHER } from '../../../tokens/api-usage/api-usage-event-publisher.token.js';
import { API_USAGE_METER } from '../../../tokens/api-usage/api-usage-meter.token.js';

/**
 * Constant apiUsageMeterProvider
 *
 * @description
 * Builds the meter of the instance on the background publisher, with the system clock and random
 * UUIDs; `null` while metering is off.
 *
 * @type {FactoryProvider<ApiUsageMeter | null>}
 */
export const apiUsageMeterProvider: FactoryProvider<ApiUsageMeter | null> = {
  provide: API_USAGE_METER,
  inject: [API_USAGE_EVENT_PUBLISHER],
  useFactory: (events: BackgroundEventPublisher | null): ApiUsageMeter | null =>
    events === null
      ? null
      : new ApiUsageMeter(
          createApiUsagePublisherAdapter(events),
          createApiUsageMonitorAdapter(),
          () => Date.now(),
          () => randomUUID(),
        ),
};
