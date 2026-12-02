/**
 * Interface OrganizationStorage
 *
 * @description
 * Outgoing port of the storage the current organization uses, which billing-service measures
 * (`storage.attachmentBytesUsed` of `GET /internal/v1/billing/subscription`).
 */
export interface OrganizationStorage {
  // #region Methods
  /**
   * Method readAttachmentBytes
   *
   * @description
   * Reads the bytes of attachments of the organization, while the aggregate still waits.
   *
   * @param {AbortSignal} signal - Cancels the read when the aggregate stops waiting.
   * @returns {Promise<number>} The bytes used by attachments.
   */
  readAttachmentBytes(signal: AbortSignal): Promise<number>;
  // #endregion
}
