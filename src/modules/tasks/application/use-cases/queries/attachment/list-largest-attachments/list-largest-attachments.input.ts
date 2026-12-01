/** The validated query of `GET /v1/attachments/largest`. */
export interface ListLargestAttachmentsInput {
  // #region Properties
  /** The public cursor of the previous page, sealed by this gateway. */
  readonly cursor?: string;

  /** Page size, 1 to 100. */
  readonly limit: number;
  // #endregion
}
