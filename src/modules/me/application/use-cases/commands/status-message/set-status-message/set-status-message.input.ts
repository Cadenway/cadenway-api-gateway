import type { StatusMessageChoice } from '../../../../models/status-message/status-message-choice.model.js';

/**
 * Interface SetStatusMessageInput
 *
 * @description
 * A save of the status message of the account of the verified session.
 */
export interface SetStatusMessageInput {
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
   * Property message
   *
   * @description
   * The whole message that replaces the current one.
   *
   * @type {StatusMessageChoice}
   * @readonly
   */
  readonly message: StatusMessageChoice;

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
