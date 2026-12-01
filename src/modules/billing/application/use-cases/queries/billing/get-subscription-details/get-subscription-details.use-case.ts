import type { VersionedAnswer } from '../../../../models/billing/versioned-answer.model.js';
import type { SubscriptionChangesPort } from '../../../../ports/outbound/billing/subscription-changes/subscription-changes.port.js';

/** Reads the subscription details of the selected organization for its current owner. */
export class GetSubscriptionDetails {
  // #region Constructor
  /** Binds the owner-verified subscription source. */
  public constructor(private readonly subscription: SubscriptionChangesPort) {}
  // #endregion

  // #region Methods
  /** Resolves the details and the `ETag` of the subscription record. */
  public execute(): Promise<VersionedAnswer> {
    return this.subscription.readDetails();
  }
  // #endregion
}
