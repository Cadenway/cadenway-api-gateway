/**
 * Protects the storage-service cursor of `GET /v1/attachments/largest`, which may carry the id of
 * a redacted record, with authenticated encryption bound to the organization and the operation.
 */
export interface LargestAttachmentCursor {
  // #region Methods
  /** Encrypts any storage cursor the internal contract permits, whatever its length. */
  seal(cursor: string, organizationId: string): string;

  /** Authenticates and decrypts a cursor sealed for exactly this organization, or returns null. */
  open(cursor: string, organizationId: string): string | null;
  // #endregion
}
