import type { InvitationLinkRegistry } from '../../../../ports/outbound/organization-service/invitation-links/invitation-link-registry.port.js';

/** Disables the invitation link of the current organization; its token stops working at once. */
export class DisableInvitationLink {
  // #region Constructor
  /** Binds the invitation links of organization-service. */
  public constructor(private readonly registry: InvitationLinkRegistry) {}
  // #endregion

  // #region Methods
  /** Resolves once there is no link, also when there was none. */
  public execute(): Promise<void> {
    return this.registry.disableInvitationLink();
  }
  // #endregion
}
