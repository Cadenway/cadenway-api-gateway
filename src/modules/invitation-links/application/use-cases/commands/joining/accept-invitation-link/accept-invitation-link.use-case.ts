import type { OrganizationServiceDocument } from '../../../../models/organization-service/organization-service-document.model.js';
import type { InvitationLinkRegistry } from '../../../../ports/outbound/organization-service/invitation-links/invitation-link-registry.port.js';

/** Makes the account of the session a member of the organization of an invitation link. */
export class AcceptInvitationLink {
  // #region Constructor
  /** Binds the invitation links of organization-service. */
  public constructor(private readonly registry: InvitationLinkRegistry) {}
  // #endregion

  // #region Methods
  /** organization-service checks the link, the domain and the seats, in that order. */
  public execute(userId: string, token: string): Promise<OrganizationServiceDocument> {
    return this.registry.acceptInvitationLink(userId, token);
  }
  // #endregion
}
