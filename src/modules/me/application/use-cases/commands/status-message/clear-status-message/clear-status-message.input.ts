/**
 * Interface ClearStatusMessageInput
 *
 * @description
 * A clear of the status message of the account of the verified session.
 */
export interface ClearStatusMessageInput {
  // #region Properties
  /**
   * Property userId
   *
   * @description
   * Id of the account, as the introspection of the session returned it; never an id the request
   * names.
   *
   * @type {string}
   * @readonly
   */
  readonly userId: string;

  /**
   * Property ifMatch
   *
   * @description
   * `If-Match` of the public request, relayed unchanged; `undefined` without one.
   *
   * @type {string | undefined}
   * @readonly
   */
  readonly ifMatch: string | undefined;
  // #endregion
}
