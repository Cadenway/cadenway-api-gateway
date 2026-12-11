/**
 * A desktop sign-in handoff approval identity-service recorded for one challenge of a session:
 * the id the issue of a code names, and when it ends unused.
 */
export interface DesktopHandoffApproval {
  // #region Properties
  /** Id of the approval, which one issue for the challenge consumes. */
  readonly approvalId: string;

  /** When the approval ends unused, as an ISO 8601 instant, 5 minutes after the confirmation. */
  readonly expiresAt: string;
  // #endregion
}
