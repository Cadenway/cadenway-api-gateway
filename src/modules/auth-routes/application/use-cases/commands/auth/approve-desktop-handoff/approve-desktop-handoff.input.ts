/** The confirmation of the person of a session for one desktop sign-in handoff. */
export interface ApproveDesktopHandoffInput {
  // #region Properties
  /** Id of the session, as its introspection returned it; never an id the request names. */
  readonly sessionId: string;

  /** The `S256` challenge of the desktop application, which the approval is for. */
  readonly codeChallenge: string;

  /** The method of the challenge: `S256` only. */
  readonly codeChallengeMethod: 'S256';

  /** The password of the account. A secret: never logged. */
  readonly password?: string;

  /** The 6 digits of the authenticator app. A secret: never logged. */
  readonly code?: string;

  /** The 6 digits emailed for this session. A secret: never logged. */
  readonly emailCode?: string;
  // #endregion
}
