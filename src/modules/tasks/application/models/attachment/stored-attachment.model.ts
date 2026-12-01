/** One ready attachment of a storage-service page, before the gateway decides what to disclose. */
export interface StoredAttachment {
  // #region Properties
  /** Id of the attachment. */
  readonly id: string;

  /** Key of the task the file is attached to. */
  readonly taskKey: string;

  /** Original file name. */
  readonly fileName: string;

  /** Media type. */
  readonly contentType: string;

  /** Verified size, in bytes. */
  readonly sizeBytes: number;

  /** Account that uploaded the file, `null` for a public intake submission. */
  readonly authorUserId: string | null;

  /** When the upload completed. */
  readonly uploadedAt: string;

  /** Version of the attachment. */
  readonly version: number;
  // #endregion
}
