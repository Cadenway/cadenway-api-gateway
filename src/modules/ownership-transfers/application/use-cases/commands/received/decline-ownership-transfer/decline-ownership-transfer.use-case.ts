import type { OwnershipTransferRegistry } from '../../../../ports/outbound/organization-service/ownership-transfers/ownership-transfer-registry.port.js';

/** Declines a transfer of ownership proposed to the account of the session. */
export class DeclineOwnershipTransfer {
  // #region Constructor
  /** Binds the transfers of organization-service. */
  public constructor(private readonly registry: OwnershipTransferRegistry) {}
  // #endregion

  // #region Methods
  /** organization-service makes the checks of the acceptance. */
  public execute(userId: string, transferId: string): Promise<void> {
    return this.registry.declineOwnershipTransfer(userId, transferId);
  }
  // #endregion
}
