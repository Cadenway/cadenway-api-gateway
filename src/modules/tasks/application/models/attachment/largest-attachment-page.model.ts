import type { RedactedLargestAttachment } from './redacted-largest-attachment.model.js';
import type { VisibleLargestAttachment } from './visible-largest-attachment.model.js';

/** One public page of the largest attachments, as many items as the storage page. */
export interface LargestAttachmentPage {
  // #region Properties
  /** Every record of the storage page, in its order, visible or redacted. */
  readonly items: readonly (VisibleLargestAttachment | RedactedLargestAttachment)[];

  /** The sealed public cursor of the next page; `null` on the last page. */
  readonly nextCursor: string | null;
  // #endregion
}
