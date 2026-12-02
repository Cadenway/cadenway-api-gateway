import type { OrganizationDeletionRegistry } from '../../../../ports/outbound/organization-service/organization-deletions/organization-deletion-registry.port.js';

/** Cancels a pending deletion of an organization the account of the session owns. */
export class CancelOrganizationDeletion {
  // #region Constructor
  /** Binds the deletions of organization-service. */
  public constructor(private readonly registry: OrganizationDeletionRegistry) {}
  // #endregion

  // #region Methods
  /** organization-service checks the owner and that the deletion is still pending. */
  public execute(userId: string, deletionId: string): Promise<void> {
    return this.registry.cancelDeletion(userId, deletionId);
  }
  // #endregion
}
