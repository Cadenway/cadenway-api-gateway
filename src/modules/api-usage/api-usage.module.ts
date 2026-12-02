import { Module } from '@nestjs/common';

import { apiUsageEventPublisherProvider } from './composition/providers/adapters/api-usage/api-usage-event-publisher.provider.js';
import { apiUsageSchedulerProvider } from './composition/providers/adapters/api-usage/api-usage-scheduler.provider.js';
import { apiUsageMeterProvider } from './composition/providers/use-cases/api-usage/api-usage-meter.provider.js';
import { recordApiCallProvider } from './composition/providers/use-cases/api-usage/record-api-call.provider.js';
import { RecordApiCall } from './public/api-usage/record-api-call.js';

/**
 * Class ApiUsageModule
 *
 * @description
 * The metering of the personal API token calls for the monthly API allowance: one meter per
 * instance, which `rate-limit` feeds through `RecordApiCall` once a call passed authentication and
 * the per-minute rate limit, and which publishes `api-usage.recorded.v1`. With
 * `API_USAGE_METERING_ENABLED` off, the publisher, the meter and the scheduler are `null` and
 * nothing touches NATS; on, the broker connection opens in the background once the gateway
 * started, in an application context of its own, so the HTTP server never waits for NATS.
 */
@Module({
  providers: [
    apiUsageEventPublisherProvider,
    apiUsageMeterProvider,
    recordApiCallProvider,
    apiUsageSchedulerProvider,
  ],
  exports: [RecordApiCall],
})
export class ApiUsageModule {}
