import type { StoredAttachment } from './stored-attachment.model.js';

/** An attachment of a task the caller can read, with all its metadata. */
export interface VisibleLargestAttachment extends StoredAttachment {
  // #region Properties
  /** Tells the visible item apart. */
  readonly redacted: false;
  // #endregion
}
