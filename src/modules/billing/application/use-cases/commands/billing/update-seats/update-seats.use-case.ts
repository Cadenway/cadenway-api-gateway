import type { SubscriptionWrite } from '../../../../models/billing/subscription-write.model.js';
import type { VersionedAnswer } from '../../../../models/billing/versioned-answer.model.js';
import type { SubscriptionChangesPort } from '../../../../ports/outbound/billing/subscription-changes/subscription-changes.port.js';

/** Changes the billed seats of the selected organization for its current owner. */
export class UpdateSeats {
  // #region Constructor
  /** Binds the owner-verified subscription source. */
  public constructor(private readonly subscription: SubscriptionChangesPort) {}
  // #endregion

  // #region Methods
  /** Forwards the quantity with its version and key; Billing decides and replays. */
  public execute(
    body: { readonly quantity: number },
    write: SubscriptionWrite,
  ): Promise<VersionedAnswer> {
    return this.subscription.updateSeats(body, write);
  }
  // #endregion
}
