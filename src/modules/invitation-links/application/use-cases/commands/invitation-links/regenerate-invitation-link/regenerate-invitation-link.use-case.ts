import type { OrganizationServiceDocument } from '../../../../models/organization-service/organization-service-document.model.js';
import type { InvitationLinkRegistry } from '../../../../ports/outbound/organization-service/invitation-links/invitation-link-registry.port.js';

/** Gives the invitation link of the current organization a new token. */
export class RegenerateInvitationLink {
  // #region Constructor
  /** Binds the invitation links of organization-service. */
  public constructor(private readonly registry: InvitationLinkRegistry) {}
  // #endregion

  // #region Methods
  /** Relays the `Idempotency-Key`, which organization-service replays. */
  public execute(idempotencyKey: string): Promise<OrganizationServiceDocument> {
    return this.registry.regenerateInvitationLink(idempotencyKey);
  }
  // #endregion
}
