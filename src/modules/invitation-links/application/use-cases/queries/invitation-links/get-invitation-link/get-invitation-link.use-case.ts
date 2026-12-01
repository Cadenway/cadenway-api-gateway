import type { OrganizationServiceDocument } from '../../../../models/organization-service/organization-service-document.model.js';
import type { InvitationLinkRegistry } from '../../../../ports/outbound/organization-service/invitation-links/invitation-link-registry.port.js';

/** Reads the invitation link of the current organization, with its token. */
export class GetInvitationLink {
  // #region Constructor
  /** Binds the invitation links of organization-service. */
  public constructor(private readonly registry: InvitationLinkRegistry) {}
  // #endregion

  // #region Methods
  /** organization-service decides who may read it (owner and admins). */
  public execute(): Promise<OrganizationServiceDocument> {
    return this.registry.getInvitationLink();
  }
  // #endregion
}
