/** The start of a re-authentication at the company SSO for the session of the request. */
export interface StartSsoReauthenticationInput {
  // #region Properties
  /** Id of the session, as its introspection returned it; never an id the request names. */
  readonly sessionId: string;

  /**
   * The place of this start among the starts of the browser, when the browser sent one. Only its
   * order counts, and identity-service alone compares it with the flows of the session.
   */
  readonly attemptSequence?: number;
  // #endregion
}
