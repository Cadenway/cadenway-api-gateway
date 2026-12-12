/** The start of a company SSO confirmation for one desktop sign-in handoff of a session. */
export interface StartDesktopHandoffSsoApprovalInput {
  // #region Properties
  /** Id of the session, as its introspection returned it; never an id the request names. */
  readonly sessionId: string;

  /** The `S256` challenge of the desktop application, which the flow keeps. */
  readonly codeChallenge: string;

  /** The method of the challenge: `S256` only. */
  readonly codeChallengeMethod: 'S256';

  /** The place of this start among the desktop approval starts of the browser, when sent. */
  readonly attemptSequence?: number;
  // #endregion
}
