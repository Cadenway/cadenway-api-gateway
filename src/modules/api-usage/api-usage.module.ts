import { Module } from '@nestjs/common';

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
 * `API_USAGE_METERING_ENABLED` off the meter and its scheduler are `null` and nothing reaches
 * NATS; on, the global `MessagingModule` that `AppModule` adds provides the publisher.
 */
@Module({
  providers: [apiUsageMeterProvider, recordApiCallProvider, apiUsageSchedulerProvider],
  exports: [RecordApiCall],
})
export class ApiUsageModule {}
