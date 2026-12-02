/**
 * Interface PageRequest
 *
 * @description
 * One page of a list: the opaque cursor of the previous page, relayed unchanged, and its size.
 */
export interface PageRequest {
  // #region Properties
  /** Opaque cursor of the previous page. */
  readonly cursor?: string;

  /** Page size, 1 to 100. */
  readonly limit: number;
  // #endregion
}
