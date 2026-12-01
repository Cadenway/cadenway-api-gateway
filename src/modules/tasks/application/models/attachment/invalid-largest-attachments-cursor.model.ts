/** The cursor was not sealed by this gateway for this organization and operation, or storage refused it. */
export class InvalidLargestAttachmentsCursor extends Error {
  // #region Constructor
  /** Exposes a stable diagnostic without including the submitted cursor. */
  public constructor() {
    super('The largest attachments cursor is invalid for this request.');
    this.name = 'InvalidLargestAttachmentsCursor';
  }
  // #endregion
}
