/**
 * A re-authentication flow at the company SSO that identity-service started for a session: where
 * the browser goes and the browser binding the gateway keeps in its flow cookie.
 */
export interface SsoReauthenticationFlow {
  // #region Properties
  /** URL of the SAML identity provider the browser navigates to. */
  readonly authorizationUrl: string;

  /** Opaque browser binding, written only to the HTTP-only flow cookie and never logged. */
  readonly browserBinding: string;

  /** Expiration of the flow as an ISO 8601 instant, at most 10 minutes after its start. */
  readonly expiresAt: string;
  // #endregion
}
