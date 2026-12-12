/** The issue of a desktop sign-in handoff code by the session of the request. */
export interface IssueDesktopHandoffInput {
  // #region Properties
  /** Id of the session, as its introspection returned it; never an id the request names. */
  readonly sessionId: string;

  /** The `S256` challenge of the desktop application, which the code is bound to. */
  readonly codeChallenge: string;

  /** The method of the challenge: `S256` only. */
  readonly codeChallengeMethod: 'S256';

  /** The approval the issue consumes, as the request named it. */
  readonly approvalId?: string;
  // #endregion
}
