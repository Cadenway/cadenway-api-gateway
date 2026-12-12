/** A desktop sign-in handoff code identity-service issued, returned once. */
export interface DesktopHandoff {
  // #region Properties
  /** The single-use code the desktop window redeems. A secret: never logged. */
  readonly code: string;

  /** When the code stops working, as an ISO 8601 instant, 120 seconds after the issue. */
  readonly expiresAt: string;
  // #endregion
}
