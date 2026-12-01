/** storage-service answered a next cursor the gateway cannot seal: outside its contract. */
export class UnsealableLargestAttachmentsCursor extends Error {
  // #region Constructor
  /** Exposes a stable diagnostic without including the storage cursor. */
  public constructor() {
    super('storage-service answered a largest attachments cursor the gateway cannot seal.');
    this.name = 'UnsealableLargestAttachmentsCursor';
  }
  // #endregion
}
