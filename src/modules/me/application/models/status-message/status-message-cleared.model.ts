/**
 * Interface StatusMessageCleared
 *
 * @description
 * What a clear of the status message answers: no body, only the version after the clear.
 */
export interface StatusMessageCleared {
  // #region Properties
  /**
   * Property etag
   *
   * @description
   * Strong `ETag` of identity-service, `"<version>"`, relayed unchanged on the public `204`.
   *
   * @type {string}
   * @readonly
   */
  readonly etag: string;
  // #endregion
}
