import type { SubscriptionWrite } from '../../../../models/billing/subscription-write.model.js';
import type { SubscriptionChangesPort } from '../../../../ports/outbound/billing/subscription-changes/subscription-changes.port.js';

/** Cancels the scheduled return to Free, for the current owner. */
export class CancelPlanChange {
  // #region Constructor
  /** Binds the owner-verified subscription source. */
  public constructor(private readonly subscription: SubscriptionChangesPort) {}
  // #endregion

  // #region Methods
  /** Forwards the version and key and resolves the new record `ETag`. */
  public execute(write: SubscriptionWrite): Promise<{ readonly etag: string }> {
    return this.subscription.cancelPlanChange(write);
  }
  // #endregion
}
