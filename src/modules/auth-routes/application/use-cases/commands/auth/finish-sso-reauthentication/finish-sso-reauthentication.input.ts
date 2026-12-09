/** The redemption of a re-authentication receipt in the session of the request. */
export interface FinishSsoReauthenticationInput {
  // #region Properties
  /** Id of the session, as its introspection returned it; never an id the request names. */
  readonly sessionId: string;

  /** Single-use receipt read from the HTTP-only continuation cookie. A secret: never logged. */
  readonly receipt: string;

  /**
   * The 6 digits of the authenticator app, for the method `sso-and-authenticator-app`, when the
   * browser sent them. A secret: never logged.
   */
  readonly code?: string;
  // #endregion
}
