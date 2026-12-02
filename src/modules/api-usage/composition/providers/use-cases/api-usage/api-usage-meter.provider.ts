import { randomUUID } from 'node:crypto';

import { CONFIG } from '@cadenway/nest-common';
import { EventPublisher } from '@cadenway/nest-messaging';
import type { FactoryProvider } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import { ApiUsageMeter } from '../../../../application/services/api-usage/api-usage-meter.service.js';
import { createApiUsageMonitorAdapter } from '../../../../infrastructure/adapters/logging/api-usage-monitor.adapter.js';
import { createApiUsagePublisherAdapter } from '../../../../infrastructure/adapters/nats/api-usage-publisher.adapter.js';
import { API_USAGE_METER } from '../../../tokens/api-usage/api-usage-meter.token.js';

/**
 * Constant apiUsageMeterProvider
 *
 * @description
 * Builds the meter of the instance when `API_USAGE_METERING_ENABLED` is `true`, publishing
 * through the `EventPublisher` of the global `MessagingModule`, with the system clock and random
 * UUIDs. Metering off, it provides `null` and needs no broker. Metering on without a
 * `MessagingModule` is a wiring defect and stops the start-up.
 *
 * @type {FactoryProvider<ApiUsageMeter | null>}
 */
export const apiUsageMeterProvider: FactoryProvider<ApiUsageMeter | null> = {
  provide: API_USAGE_METER,
  inject: [CONFIG, { token: EventPublisher, optional: true }],
  useFactory: (config: Readonly<AppConfig>, events?: EventPublisher): ApiUsageMeter | null => {
    if (!config.API_USAGE_METERING_ENABLED) {
      return null;
    }
    if (events === undefined) {
      throw new Error(
        'API_USAGE_METERING_ENABLED is true but no MessagingModule provides an EventPublisher.',
      );
    }
    return new ApiUsageMeter(
      createApiUsagePublisherAdapter(events),
      createApiUsageMonitorAdapter(),
      () => Date.now(),
      () => randomUUID(),
    );
  },
};
