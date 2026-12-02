/** The browser a link or a removal came from, as the gateway saw it: shown in the security email. */
export interface Client {
  // #region Properties
  /** Address supplied by the trusted HTTP edge. */
  readonly ipAddress: string;

  /** User agent supplied by the browser, `null` without one. */
  readonly userAgent: string | null;
  // #endregion
}
