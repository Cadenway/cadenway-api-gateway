/** What the owner sends to start hosted Checkout. */
export interface CheckoutRequest {
  // #region Properties
  /** The plan bought through self-service Checkout. */
  readonly plan: 'team';

  /** The price interval the owner picks; Billing's default Checkout interval when absent. */
  readonly interval?: 'month' | 'year';
  // #endregion
}
