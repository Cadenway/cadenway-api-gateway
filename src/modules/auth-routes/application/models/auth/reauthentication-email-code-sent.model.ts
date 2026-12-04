/** Delivery information for a session-bound email confirmation code. */
export interface ReauthenticationEmailCodeSent {
  // #region Properties
  /** Current verified address selected by Identity. */
  readonly email: string;

  /** Instant at which the issued code expires. */
  readonly expiresAt: string;

  /** Instant at which another code may be requested. */
  readonly resendAvailableAt: string;
  // #endregion
}
