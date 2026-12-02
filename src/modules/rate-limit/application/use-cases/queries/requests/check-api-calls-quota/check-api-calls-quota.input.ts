/**
 * Interface CheckApiCallsQuotaInput
 *
 * @description
 * A request of a personal API token the per-minute rate limit admitted.
 */
export interface CheckApiCallsQuotaInput {
  // #region Properties
  /**
   * Property organizationId
   *
   * @description
   * Organization the token was created in, as the introspection returned it.
   *
   * @type {string}
   * @readonly
   */
  readonly organizationId: string;
  // #endregion
}
