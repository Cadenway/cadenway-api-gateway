import type { OrganizationServiceDocument } from '../../../../models/organization-service/organization-service-document.model.js';
import type { PageRequest } from '../../../../models/pages/page-request.model.js';
import type { OwnershipTransferRegistry } from '../../../../ports/outbound/organization-service/ownership-transfers/ownership-transfer-registry.port.js';

/** Lists the pending transfers of ownership proposed to the account of the session. */
export class ListReceivedOwnershipTransfers {
  // #region Constructor
  /** Binds the transfers of organization-service. */
  public constructor(private readonly registry: OwnershipTransferRegistry) {}
  // #endregion

  // #region Methods
  /** Reads across organizations for the user of the introspection, whatever the current one. */
  public execute(userId: string, page: PageRequest): Promise<OrganizationServiceDocument> {
    return this.registry.listReceivedOwnershipTransfers(userId, page);
  }
  // #endregion
}
