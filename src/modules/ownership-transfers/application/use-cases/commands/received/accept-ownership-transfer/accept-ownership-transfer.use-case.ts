import type { OrganizationServiceDocument } from '../../../../models/organization-service/organization-service-document.model.js';
import type { OwnershipTransferRegistry } from '../../../../ports/outbound/organization-service/ownership-transfers/ownership-transfer-registry.port.js';

/** Makes the account of the session the owner of the organization of a transfer proposed to it. */
export class AcceptOwnershipTransfer {
  // #region Constructor
  /** Binds the transfers of organization-service. */
  public constructor(private readonly registry: OwnershipTransferRegistry) {}
  // #endregion

  // #region Methods
  /** organization-service checks that the transfer proposes the caller and is still pending. */
  public execute(userId: string, transferId: string): Promise<OrganizationServiceDocument> {
    return this.registry.acceptOwnershipTransfer(userId, transferId);
  }
  // #endregion
}
