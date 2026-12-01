import type { OwnershipTransferRegistry } from '../../../../ports/outbound/organization-service/ownership-transfers/ownership-transfer-registry.port.js';

/** Cancels the pending transfer of ownership of the current organization. */
export class CancelOwnershipTransfer {
  // #region Constructor
  /** Binds the transfers of organization-service. */
  public constructor(private readonly registry: OwnershipTransferRegistry) {}
  // #endregion

  // #region Methods
  /** Resolves once none is pending, also when none was; organization-service checks the owner. */
  public execute(): Promise<void> {
    return this.registry.cancelOwnershipTransfer();
  }
  // #endregion
}
