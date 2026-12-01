import type { SubscriptionWrite } from '../../../../models/billing/subscription-write.model.js';
import type { SubscriptionChangesPort } from '../../../../ports/outbound/billing/subscription-changes/subscription-changes.port.js';

/** Cancels the seat decrease scheduled for the renewal, for the current owner. */
export class CancelSeatChange {
  // #region Constructor
  /** Binds the owner-verified subscription source. */
  public constructor(private readonly subscription: SubscriptionChangesPort) {}
  // #endregion

  // #region Methods
  /** Forwards the version and key and resolves the new record `ETag`. */
  public execute(write: SubscriptionWrite): Promise<{ readonly etag: string }> {
    return this.subscription.cancelSeatChange(write);
  }
  // #endregion
}
