/** A validated Billing answer with the `ETag` of the subscription record it reflects. */
export interface VersionedAnswer {
  // #region Properties
  /** The body Billing answered, validated against its internal contract. */
  readonly body: object;

  /** Strong entity tag of the subscription record, `"<version>"`. */
  readonly etag: string;
  // #endregion
}
