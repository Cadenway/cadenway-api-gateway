import type { SubscriptionWrite } from '../../../application/models/billing/subscription-write.model.js';
import type { VersionedAnswer } from '../../../application/models/billing/versioned-answer.model.js';
import type { SubscriptionChangesPort } from '../../../application/ports/outbound/billing/subscription-changes/subscription-changes.port.js';
import {
  billingFailure,
  requireCurrentOwner,
  type CurrentMembershipReader,
} from './owner-authority.js';

/** The generated Billing operations needed by the subscription details and changes. */
export interface BillingSubscriptionChangesClient {
  // #region Methods
  /** Reads the details and the record `ETag`. */
  getSubscriptionDetails(): Promise<VersionedAnswer>;

  /** Sends one seat change, never retried. */
  updateSeats(
    body: { readonly quantity: number },
    write: SubscriptionWrite,
  ): Promise<VersionedAnswer>;

  /** Sends one cancellation of the scheduled seat decrease, never retried. */
  cancelSeatChange(write: SubscriptionWrite): Promise<{ readonly etag: string }>;

  /** Sends one scheduled return to Free, never retried. */
  schedulePlanChange(
    body: { readonly plan: 'free' },
    write: SubscriptionWrite,
  ): Promise<VersionedAnswer>;

  /** Sends one cancellation of the scheduled plan change, never retried. */
  cancelPlanChange(write: SubscriptionWrite): Promise<{ readonly etag: string }>;
  // #endregion
}

/**
 * Confirms the current owner with Organization before each Billing call, retries included, then
 * relays it. Billing client errors keep their details (`details.version` of a version mismatch,
 * `details.seatsInUse` of a quantity below usage) for the public route to filter; other failures
 * are sanitized.
 */
export function createSubscriptionChangesAdapter(
  organizations: CurrentMembershipReader,
  billing: BillingSubscriptionChangesClient,
): SubscriptionChangesPort {
  async function call<TResult>(operation: () => Promise<TResult>): Promise<TResult> {
    await requireCurrentOwner(organizations);
    try {
      return await operation();
    } catch (error: unknown) {
      throw billingFailure(error);
    }
  }

  return {
    readDetails: () => call(() => billing.getSubscriptionDetails()),
    updateSeats: (body, write) => call(() => billing.updateSeats(body, write)),
    cancelSeatChange: (write) => call(() => billing.cancelSeatChange(write)),
    schedulePlanChange: (body, write) => call(() => billing.schedulePlanChange(body, write)),
    cancelPlanChange: (write) => call(() => billing.cancelPlanChange(write)),
  };
}
