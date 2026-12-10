/** Opaque one-use receipt and the instant when it stops working. */
export interface FederatedReceipt {
  // #region Properties
  /** Secret returned only to the browser's receipt cookie. */
  readonly receipt: string;

  /** Expiration as an ISO 8601 instant. */
  readonly expiresAt: string;

  /**
   * Intent of the flow, fixed at its start: `link` for a flow started to link a provider to an
   * account. identity-service omits it for a sign-in flow, and an absent member means `sign-in`.
   */
  readonly intent?: 'sign-in' | 'link' | undefined;

  /**
   * Purpose of a flow that `intent` does not name, fixed at its start: `reauthentication` for a
   * flow started by `POST /v1/auth/reauthentication/sso`. Read before `intent`. identity-service
   * omits it otherwise; the contract keeps it an open string, so an unknown value is refused.
   */
  readonly purpose?: string | undefined;
  // #endregion
}
