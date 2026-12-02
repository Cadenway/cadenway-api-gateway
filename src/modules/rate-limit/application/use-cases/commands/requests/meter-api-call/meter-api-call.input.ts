/**
 * Interface MeterApiCallInput
 *
 * @description
 * A request of a personal API token the per-minute rate limit admitted.
 */
export interface MeterApiCallInput {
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

  /**
   * Property apiTokenId
   *
   * @description
   * Id of the token, as the introspection returned it; never its secret.
   *
   * @type {string}
   * @readonly
   */
  readonly apiTokenId: string;
  // #endregion
}
