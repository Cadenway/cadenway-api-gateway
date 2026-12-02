import { CONFIG } from '@cadenway/nest-common';
import type { FactoryProvider } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import {
  BackgroundEventPublisher,
  openMessagingSession,
} from '../../../../infrastructure/adapters/nats/background-event-publisher.adapter.js';
import { API_USAGE_EVENT_PUBLISHER } from '../../../tokens/api-usage/api-usage-event-publisher.token.js';

/**
 * Constant API_USAGE_PUBLISH_TIMEOUT_MS
 *
 * @description
 * How long one publication of a usage record waits for the JetStream acknowledgement, in
 * milliseconds. Shorter than the 5 seconds of the kit so that the shutdown flush, bounded at 3
 * seconds, can still retry a record once.
 *
 * @type {number}
 */
export const API_USAGE_PUBLISH_TIMEOUT_MS: number = 2000;

/**
 * Constant apiUsageEventPublisherProvider
 *
 * @description
 * Builds the background publisher of the metering when `API_USAGE_METERING_ENABLED` is `true`:
 * `MessagingModule.forRoot` of `@cadenway/nest-messaging` for the `api-gateway` service, with
 * `NATS_URL`, `NATS_USER` and `NATS_PASSWORD`, opened in an application context of its own once
 * the gateway started, never before it serves. Metering off, it provides `null` and nothing
 * touches NATS.
 *
 * @type {FactoryProvider<BackgroundEventPublisher | null>}
 */
export const apiUsageEventPublisherProvider: FactoryProvider<BackgroundEventPublisher | null> = {
  provide: API_USAGE_EVENT_PUBLISHER,
  inject: [CONFIG],
  useFactory: (config: Readonly<AppConfig>): BackgroundEventPublisher | null => {
    if (!config.API_USAGE_METERING_ENABLED) {
      return null;
    }
    const servers = config.NATS_URL;
    if (servers === undefined) {
      throw new Error('NATS_URL is required while API_USAGE_METERING_ENABLED is true.');
    }
    return new BackgroundEventPublisher(() =>
      openMessagingSession({
        service: 'api-gateway',
        servers,
        ...(config.NATS_USER === undefined ? {} : { user: config.NATS_USER }),
        ...(config.NATS_PASSWORD === undefined ? {} : { password: config.NATS_PASSWORD }),
        publishTimeoutMs: API_USAGE_PUBLISH_TIMEOUT_MS,
      }),
    );
  },
};
