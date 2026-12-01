import type { OwnershipTransferRegistry } from '../../../application/ports/outbound/organization-service/ownership-transfers/ownership-transfer-registry.port.js';
import type { OrganizationServiceClient } from '../../../../../clients/organization-service.client.js';

/**
 * Function createOwnershipTransferRegistryAdapter
 *
 * @description
 * Binds the transfer of ownership port to the validating technical client of organization-service.
 *
 * @param {OrganizationServiceClient} client - Technical HTTP client for organization-service.
 * @returns {OwnershipTransferRegistry} Local adapter for the capability.
 */
export function createOwnershipTransferRegistryAdapter(
  client: OrganizationServiceClient,
): OwnershipTransferRegistry {
  return {
    getOwnershipTransfer: () => client.getOwnershipTransfer(),
    requestOwnershipTransfer: (request) =>
      client.requestOwnershipTransfer(
        { memberId: request.memberId },
        request.idempotencyKey,
        request.ifMatch,
      ),
    cancelOwnershipTransfer: () => client.cancelOwnershipTransfer(),
    listReceivedOwnershipTransfers: (userId, page) =>
      client.listReceivedOwnershipTransfers(userId, { ...page }),
    acceptOwnershipTransfer: (userId, transferId) =>
      client.acceptOwnershipTransfer(userId, transferId),
    declineOwnershipTransfer: (userId, transferId) =>
      client.declineOwnershipTransfer(userId, transferId),
  };
}
