import type { OrganizationServiceDocument } from '../../../../models/organization-service/organization-service-document.model.js';
import type { OwnershipTransferRegistry } from '../../../../ports/outbound/organization-service/ownership-transfers/ownership-transfer-registry.port.js';

/** Reads the pending or expired transfer of ownership of the current organization. */
export class GetOwnershipTransfer {
  // #region Constructor
  /** Binds the transfers of organization-service. */
  public constructor(private readonly registry: OwnershipTransferRegistry) {}
  // #endregion

  // #region Methods
  /** organization-service decides who may read it (the owner). */
  public execute(): Promise<OrganizationServiceDocument> {
    return this.registry.getOwnershipTransfer();
  }
  // #endregion
}
