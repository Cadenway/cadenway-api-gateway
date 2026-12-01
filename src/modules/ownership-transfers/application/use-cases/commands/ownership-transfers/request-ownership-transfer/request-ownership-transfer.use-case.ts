import type { OrganizationServiceDocument } from '../../../../models/organization-service/organization-service-document.model.js';
import type { OwnershipTransferRequest } from '../../../../models/ownership-transfers/ownership-transfer-request.model.js';
import type { OwnershipTransferRegistry } from '../../../../ports/outbound/organization-service/ownership-transfers/ownership-transfer-registry.port.js';

/**
 * Asks a member to become the owner of the current organization, once `AuthorizeOwnershipTransfer`
 * allowed it.
 */
export class RequestOwnershipTransfer {
  // #region Constructor
  /** Binds the transfers of organization-service. */
  public constructor(private readonly registry: OwnershipTransferRegistry) {}
  // #endregion

  // #region Methods
  /** Relays the member, `Idempotency-Key` and `If-Match`; organization-service replays a key. */
  public execute(request: OwnershipTransferRequest): Promise<OrganizationServiceDocument> {
    return this.registry.requestOwnershipTransfer(request);
  }
  // #endregion
}
