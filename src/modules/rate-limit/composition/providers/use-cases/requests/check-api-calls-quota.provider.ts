import type { FactoryProvider } from '@nestjs/common';

import type { ApiCallsQuota } from '../../../../application/ports/outbound/quotas/api-calls/api-calls-quota.port.js';
import { CheckApiCallsQuota } from '../../../../application/use-cases/queries/requests/check-api-calls-quota/check-api-calls-quota.use-case.js';
import { API_CALLS_QUOTA } from '../../../tokens/requests/api-calls-quota.token.js';

/**
 * Constant checkApiCallsQuotaProvider
 *
 * @description
 * Binds the plain use case to the quota port in its owning module.
 *
 * @type {FactoryProvider<CheckApiCallsQuota>}
 */
export const checkApiCallsQuotaProvider: FactoryProvider<CheckApiCallsQuota> = {
  provide: CheckApiCallsQuota,
  inject: [API_CALLS_QUOTA],
  useFactory: (quota: ApiCallsQuota | null): CheckApiCallsQuota => new CheckApiCallsQuota(quota),
};
