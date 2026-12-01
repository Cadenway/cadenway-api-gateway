import type { StatusMessage } from './status-message.model.js';

/**
 * Interface AccountStatusMessage
 *
 * @description
 * The current status message of one account and its version, as identity-service reads it at the
 * moment of the request: the expiry is already applied.
 */
export interface AccountStatusMessage {
  // #region Properties
  /**
   * Property userId
   *
   * @description
   * Id of the account (a UUID), as identity-service writes it.
   *
   * @type {string}
   * @readonly
   */
  readonly userId: string;

  /**
   * Property statusMessage
   *
   * @description
   * The current message, `null` when there is none or it expired.
   *
   * @type {StatusMessage | null}
   * @readonly
   */
  readonly statusMessage: StatusMessage | null;

  /**
   * Property version
   *
   * @description
   * Version of the status message of the account, `0` before its first change.
   *
   * @type {number}
   * @readonly
   */
  readonly version: number;
  // #endregion
}
