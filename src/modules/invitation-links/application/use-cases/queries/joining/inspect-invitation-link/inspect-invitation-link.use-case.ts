import type { OrganizationServiceDocument } from '../../../../models/organization-service/organization-service-document.model.js';
import type { InvitationLinkRegistry } from '../../../../ports/outbound/organization-service/invitation-links/invitation-link-registry.port.js';

/** Reads the organization of an invitation link token, for nobody yet, without using it. */
export class InspectInvitationLink {
  // #region Constructor
  /** Binds the invitation links of organization-service. */
  public constructor(private readonly registry: InvitationLinkRegistry) {}
  // #endregion

  // #region Methods
  /** organization-service answers any token that is not a working one as unknown. */
  public execute(token: string): Promise<OrganizationServiceDocument> {
    return this.registry.inspectInvitationLink(token);
  }
  // #endregion
}
