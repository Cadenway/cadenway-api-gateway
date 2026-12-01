/** What the owner sends to open the Stripe Billing Portal. */
export interface PortalRequest {
  // #region Properties
  /** The portal flow to open, its home page when absent. */
  readonly flow?: 'overview' | 'payment-method-update';

  /** Path of the web application the portal returns to. */
  readonly returnPath?: string;
  // #endregion
}
