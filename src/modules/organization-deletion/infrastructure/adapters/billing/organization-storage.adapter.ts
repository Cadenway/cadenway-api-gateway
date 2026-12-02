import type { OrganizationStorage } from '../../../application/ports/outbound/billing/organization-storage/organization-storage.port.js';
import type { BillingServiceClient } from '../../../../../clients/billing-service.client.js';

/**
 * Function createOrganizationStorageAdapter
 *
 * @description
 * Binds the storage port to `getBillingSubscriptionInternal` of the validating technical client of
 * billing-service, signed for the user and organization of the request, keeping only
 * `storage.attachmentBytesUsed`.
 *
 * @param {BillingServiceClient} client - Technical HTTP client for billing-service.
 * @returns {OrganizationStorage} Local adapter for the capability.
 */
export function createOrganizationStorageAdapter(
  client: BillingServiceClient,
): OrganizationStorage {
  return {
    readAttachmentBytes: async (signal) =>
      (await client.getSubscription(signal)).storage.attachmentBytesUsed,
  };
}
