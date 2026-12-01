import type { SubscriptionWrite } from '../../../../models/billing/subscription-write.model.js';
import type { VersionedAnswer } from '../../../../models/billing/versioned-answer.model.js';
import type { SubscriptionChangesPort } from '../../../../ports/outbound/billing/subscription-changes/subscription-changes.port.js';

/** Schedules the return to Free at the renewal, for the current owner. */
export class SchedulePlanChange {
  // #region Constructor
  /** Binds the owner-verified subscription source. */
  public constructor(private readonly subscription: SubscriptionChangesPort) {}
  // #endregion

  // #region Methods
  /** Forwards the target plan with its version and key; Billing decides and replays. */
  public execute(
    body: { readonly plan: 'free' },
    write: SubscriptionWrite,
  ): Promise<VersionedAnswer> {
    return this.subscription.schedulePlanChange(body, write);
  }
  // #endregion
}
