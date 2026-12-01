import type { InvitationLinkSettings } from '../../../../models/invitation-links/invitation-link-settings.model.js';
import type { OrganizationServiceDocument } from '../../../../models/organization-service/organization-service-document.model.js';
import type { InvitationLinkRegistry } from '../../../../ports/outbound/organization-service/invitation-links/invitation-link-registry.port.js';

/** Creates the invitation link of the current organization, replacing any previous one. */
export class CreateInvitationLink {
  // #region Constructor
  /** Binds the invitation links of organization-service. */
  public constructor(private readonly registry: InvitationLinkRegistry) {}
  // #endregion

  // #region Methods
  /** Relays the settings and the `Idempotency-Key`, which organization-service replays. */
  public execute(
    settings: InvitationLinkSettings,
    idempotencyKey: string,
  ): Promise<OrganizationServiceDocument> {
    return this.registry.createInvitationLink(settings, idempotencyKey);
  }
  // #endregion
}
