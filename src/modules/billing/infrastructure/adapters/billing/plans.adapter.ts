import type { BillingServiceClient } from '../../../../../clients/billing-service.client.js';
import type { PlansPort } from '../../../application/ports/outbound/billing/plans/plans.port.js';
import { sanitizedFailure } from './owner-authority.js';

/**
 * Reads the plan catalog from Billing with the signed context of the session, organization or
 * not: the catalog holds no organization data, so no membership is checked. Failures are
 * sanitized to the declared `503` codes.
 */
export function createPlansAdapter(billing: Pick<BillingServiceClient, 'listPlans'>): PlansPort {
  return {
    async list(): Promise<object> {
      try {
        return await billing.listPlans();
      } catch (error: unknown) {
        throw sanitizedFailure(error);
      }
    },
  };
}
