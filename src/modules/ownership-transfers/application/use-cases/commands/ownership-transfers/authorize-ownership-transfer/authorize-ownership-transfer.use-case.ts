import type { OwnershipTransferAuthority } from '../../../../models/ownership-transfers/ownership-transfer-authority.model.js';
import type { OwnershipTransferAuthorization } from '../../../../models/ownership-transfers/ownership-transfer-authorization.model.js';
import type { RecentAuthentications } from '../../../../ports/outbound/identity/recent-authentications/recent-authentications.port.js';

/**
 * Class AuthorizeOwnershipTransfer
 *
 * @description
 * The first two checks of a request of transfer of ownership, which the public contract asks the
 * gateway to make before organization-service is called, in this order:
 *
 * 1. The caller is the owner, from the role of the introspection, which identity-service confirms
 *    with organization-service on every request: anybody else is refused before any question of
 *    recent authentication, so that a member never learns whether their session is recent.
 * 2. The session authenticated in the last 10 minutes, which identity-service decides, so that a
 *    stolen session cannot hand the organization over.
 *
 * organization-service checks the owner again from its own members.
 */
export class AuthorizeOwnershipTransfer {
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
    authority: OwnershipTransferAuthority,
  ): Promise<OwnershipTransferAuthorization> {
    if (authority.role !== 'owner') return 'role-forbidden';
    await this.authentications.requireRecentAuthentication(authority.sessionId);
    return 'allowed';
  }
  // #endregion
}
