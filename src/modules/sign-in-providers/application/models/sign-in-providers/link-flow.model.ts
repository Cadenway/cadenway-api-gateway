/** A federated flow of intent `link` that identity-service started for the session. */
export interface LinkFlow {
  // #region Properties
  /** HTTPS authorization endpoint of the provider the browser navigates to. */
  readonly authorizationUrl: string;

  /** Opaque browser binding, returned only in the flow cookie. Never logged. */
  readonly browserBinding: string;

  /** Expiration of the flow and its binding, an ISO 8601 instant. */
  readonly expiresAt: string;
  // #endregion
}
