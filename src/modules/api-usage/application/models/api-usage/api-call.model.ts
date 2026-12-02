/**
 * Interface ApiCall
 *
 * @description
 * One request authenticated by a personal API token that passed authentication and the
 * per-minute rate limit, identified by the ids the introspection returned, never by the secret.
 */
export interface ApiCall {
  // #region Properties
  /**
   * Property organizationId
   *
   * @description
   * Organization the token was created in, whose monthly allowance the call uses.
   *
   * @type {string}
   * @readonly
   */
  readonly organizationId: string;

  /**
   * Property apiTokenId
   *
   * @description
   * Id of the personal API token.
   *
   * @type {string}
   * @readonly
   */
  readonly apiTokenId: string;
  // #endregion
}
