import type { BillingServiceClient } from '../../../../../clients/billing-service.client.js';
import type { UsagePort } from '../../../application/ports/outbound/billing/usage/usage.port.js';
import {
  requireCurrentOwner,
  sanitizedFailure,
  type CurrentMembershipReader,
} from './owner-authority.js';

/**
 * Confirms the current owner with Organization, then reads the monthly counters from Billing
 * with the same verified context. Billing declares no client error the public route relays, so
 * every Billing failure is sanitized: a declared `503` code is kept without its details, and a
 * release that does not serve the route yet stays `503 upstream.unavailable` with its retry delay.
 */
export function createUsageAdapter(
  organizations: CurrentMembershipReader,
  billing: Pick<BillingServiceClient, 'getUsage'>,
): UsagePort {
  return {
    async read(): Promise<object> {
      await requireCurrentOwner(organizations);
      try {
        return await billing.getUsage();
      } catch (error: unknown) {
        throw sanitizedFailure(error);
      }
    },
  };
}
