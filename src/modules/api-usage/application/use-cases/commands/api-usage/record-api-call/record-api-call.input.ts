/**
 * Interface RecordApiCallInput
 *
 * @description
 * The organization and the token of a call that passed authentication and the per-minute rate
 * limit, as the introspection returned them.
 */
export interface RecordApiCallInput {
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
   * Id of the personal API token, never its secret.
   *
   * @type {string}
   * @readonly
   */
  readonly apiTokenId: string;
  // #endregion
}
