/** The version a subscription change is made from and the key that makes it replayable. */
export interface SubscriptionWrite {
  // #region Properties
  /** `If-Match` of the public request, the `"<version>"` of the subscription record. */
  readonly ifMatch: string;

  /** `Idempotency-Key` of the public request, relayed unchanged to Billing. */
  readonly idempotencyKey: string;
  // #endregion
}
