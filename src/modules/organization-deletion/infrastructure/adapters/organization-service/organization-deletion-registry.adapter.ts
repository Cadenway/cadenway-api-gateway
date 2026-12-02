import type { OrganizationDeletionRegistry } from '../../../application/ports/outbound/organization-service/organization-deletions/organization-deletion-registry.port.js';
import type { OrganizationServiceClient } from '../../../../../clients/organization-service.client.js';

/**
 * Function createOrganizationDeletionRegistryAdapter
 *
 * @description
 * Binds the deletion port to the validating technical client of organization-service.
 *
 * @param {OrganizationServiceClient} client - Technical HTTP client for organization-service.
 * @returns {OrganizationDeletionRegistry} Local adapter for the capability.
 */
export function createOrganizationDeletionRegistryAdapter(
  client: OrganizationServiceClient,
): OrganizationDeletionRegistry {
  return {
    countMembers: async () => {
      const counts = await client.getOrganizationDeletionImpact();
      return { members: counts.members, guests: counts.guests };
    },
    scheduleDeletion: (request) =>
      client.scheduleOrganizationDeletion(
        { confirmationName: request.confirmationName },
        request.idempotencyKey,
        request.ifMatch,
      ),
    listOwnedDeletions: (userId, page) =>
      client.listOwnedOrganizationDeletions(userId, { ...page }),
    cancelDeletion: (userId, deletionId) => client.cancelOrganizationDeletion(userId, deletionId),
  };
}
