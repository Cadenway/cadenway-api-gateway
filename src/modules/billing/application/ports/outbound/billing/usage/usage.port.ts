/**
 * Reads the monthly API call and automation run counters of the selected organization after
 * confirming, on every request, that the actor is its active owner.
 */
export interface UsagePort {
  // #region Properties
  /** Reads and returns Billing's validated counters of the current UTC calendar month. */
  readonly read: () => Promise<object>;
  // #endregion
}
