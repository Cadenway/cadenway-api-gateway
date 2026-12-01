/**
 * Protects the storage-service cursor of `GET /v1/attachments/largest`, which may carry the id of
 * a redacted record, with authenticated encryption bound to the organization and the operation.
 */
export interface LargestAttachmentCursor {
  // #region Methods
  /** Encrypts a storage cursor, or returns null when its size is outside the supported range. */
  seal(cursor: string, organizationId: string): string | null;

  /** Authenticates and decrypts a cursor sealed for exactly this organization, or returns null. */
  open(cursor: string, organizationId: string): string | null;
  // #endregion
}
