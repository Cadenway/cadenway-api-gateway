import type { OrganizationDeletionRequest } from '../../../../models/deletions/organization-deletion-request.model.js';
import type { OrganizationServiceDocument } from '../../../../models/organization-service/organization-service-document.model.js';
import type { OrganizationDeletionRegistry } from '../../../../ports/outbound/organization-service/organization-deletions/organization-deletion-registry.port.js';

/**
 * Schedules the deletion of the current organization in 30 days, once
 * `AuthorizeOrganizationDeletion` allowed it.
 */
export class ScheduleOrganizationDeletion {
  // #region Constructor
  /** Binds the deletions of organization-service. */
  public constructor(private readonly registry: OrganizationDeletionRegistry) {}
  // #endregion

  // #region Methods
  /**
   * Relays the confirmation, `Idempotency-Key` and `If-Match` once; organization-service replays a
   * key and decides the confirmation and the pending deletion.
   */
  public execute(request: OrganizationDeletionRequest): Promise<OrganizationServiceDocument> {
    return this.registry.scheduleDeletion(request);
  }
  // #endregion
}
