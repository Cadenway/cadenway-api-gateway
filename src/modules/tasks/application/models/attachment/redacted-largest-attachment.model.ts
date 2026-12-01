/**
 * An attachment of a task the caller cannot read: only its size and upload date, which the owners
 * and admins of the organization are authorized to see. Nothing else is ever added to it.
 */
export interface RedactedLargestAttachment {
  // #region Properties
  /** Tells the redacted item apart. */
  readonly redacted: true;

  /** Verified size, in bytes. */
  readonly sizeBytes: number;

  /** When the upload completed. */
  readonly uploadedAt: string;
  // #endregion
}
