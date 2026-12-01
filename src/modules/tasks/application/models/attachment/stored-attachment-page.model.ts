import type { StoredAttachment } from './stored-attachment.model.js';

/** One page of `listLargestAttachmentsInternal`, largest first, with the cursor of storage-service. */
export interface StoredAttachmentPage {
  // #region Properties
  /** The records of the page in descending `(sizeBytes,id)` order. */
  readonly items: readonly StoredAttachment[];

  /** Opaque cursor of storage-service, never shown to the caller; `null` on the last page. */
  readonly nextCursor: string | null;
  // #endregion
}
