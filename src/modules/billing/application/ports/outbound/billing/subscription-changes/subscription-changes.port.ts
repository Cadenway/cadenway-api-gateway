import type { SubscriptionWrite } from '../../../../models/billing/subscription-write.model.js';
import type { VersionedAnswer } from '../../../../models/billing/versioned-answer.model.js';

/**
 * The subscription details and the seat and plan changes of the selected organization. Every call
 * confirms the current owner with Organization first, retries of a write included; a write is
 * sent to Billing once and never retried automatically.
 */
export interface SubscriptionChangesPort {
  // #region Methods
  /** Reads the plan, seats, next invoice and payment details with the record `ETag`. */
  readDetails(): Promise<VersionedAnswer>;

  /** Changes the billed seats from the given version. */
  updateSeats(
    body: { readonly quantity: number },
    write: SubscriptionWrite,
  ): Promise<VersionedAnswer>;

  /** Cancels the seat decrease scheduled for the renewal and returns the record `ETag`. */
  cancelSeatChange(write: SubscriptionWrite): Promise<{ readonly etag: string }>;

  /** Schedules the return to Free at the renewal from the given version. */
  schedulePlanChange(
    body: { readonly plan: 'free' },
    write: SubscriptionWrite,
  ): Promise<VersionedAnswer>;

  /** Cancels the scheduled plan change and returns the record `ETag`. */
  cancelPlanChange(write: SubscriptionWrite): Promise<{ readonly etag: string }>;
  // #endregion
}
