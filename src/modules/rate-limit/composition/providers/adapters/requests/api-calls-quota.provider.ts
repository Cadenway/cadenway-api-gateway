import { CONFIG } from '@cadenway/nest-common';
import type { FactoryProvider } from '@nestjs/common';

import { BillingServiceClient } from '../../../../../../clients/billing-service.client.js';
import type { AppConfig } from '../../../../../../config/app-config.js';
import type { ApiCallsQuota } from '../../../../application/ports/outbound/quotas/api-calls/api-calls-quota.port.js';
import { BillingApiCallsQuota } from '../../../../infrastructure/adapters/billing/billing-api-calls-quota.adapter.js';
import { API_CALLS_QUOTA } from '../../../tokens/requests/api-calls-quota.token.js';

/**
 * Constant apiCallsQuotaProvider
 *
 * @description
 * Binds the monthly API call allowance to the statuses of Billing, kept per organization, when
 * `API_CALLS_QUOTA_ENFORCED` is `true`. Enforcement off, it provides `null` and the gateway never
 * reads a quota status.
 *
 * @type {FactoryProvider<ApiCallsQuota | null>}
 */
export const apiCallsQuotaProvider: FactoryProvider<ApiCallsQuota | null> = {
  provide: API_CALLS_QUOTA,
  inject: [CONFIG, BillingServiceClient],
  useFactory: (config: Readonly<AppConfig>, billing: BillingServiceClient): ApiCallsQuota | null =>
    config.API_CALLS_QUOTA_ENFORCED ? new BillingApiCallsQuota(billing) : null,
};
