import type { OrganizationDeletionAuthority } from '../../../../models/deletions/organization-deletion-authority.model.js';
import type { OrganizationDeletionAuthorization } from '../../../../models/deletions/organization-deletion-authorization.model.js';
import type { RecentAuthentications } from '../../../../ports/outbound/identity/recent-authentications/recent-authentications.port.js';

/**
 * Class AuthorizeOrganizationDeletion
 *
 * @description
 * The first two checks of the scheduling of a deletion, which the public contract asks the
 * gateway to make before organization-service is called, in this order:
 *
 * 1. The caller is the owner, from the role of the introspection, which identity-service confirms
 *    with organization-service on every request: anybody else is refused before any question of
 *    recent authentication.
 * 2. The session authenticated in the last 10 minutes, which identity-service decides, so that a
 *    stolen session cannot delete the organization.
 *
 * organization-service checks the owner again from its own members.
 */
export class AuthorizeOrganizationDeletion {
  // #region Constructor
  /** Binds the recent authentications of identity-service. */
  public constructor(private readonly authentications: RecentAuthentications) {}
  // #endregion

  // #region Methods
  /**
   * Resolves `role-forbidden` for a caller who is not the owner, without any call; otherwise
   * rejects with the refusal of identity-service when the session did not authenticate recently.
   */
  public async execute(
    authority: OrganizationDeletionAuthority,
  ): Promise<OrganizationDeletionAuthorization> {
    if (authority.role !== 'owner') return 'role-forbidden';
    await this.authentications.requireRecentAuthentication(authority.sessionId);
    return 'allowed';
  }
  // #endregion
}
