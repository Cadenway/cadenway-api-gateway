import type { OrganizationServiceDocument } from '../../../../models/organization-service/organization-service-document.model.js';
import type { PageRequest } from '../../../../models/pages/page-request.model.js';
import type { OrganizationDeletionRegistry } from '../../../../ports/outbound/organization-service/organization-deletions/organization-deletion-registry.port.js';

/** Lists the pending deletions of the organizations the account of the session owns. */
export class ListOwnedOrganizationDeletions {
  // #region Constructor
  /** Binds the deletions of organization-service. */
  public constructor(private readonly registry: OrganizationDeletionRegistry) {}
  // #endregion

  // #region Methods
  /** Reads across organizations for the user of the introspection, whatever the current one. */
  public execute(userId: string, page: PageRequest): Promise<OrganizationServiceDocument> {
    return this.registry.listOwnedDeletions(userId, page);
  }
  // #endregion
}
