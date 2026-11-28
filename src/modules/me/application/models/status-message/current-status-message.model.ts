import type { StatusMessage } from './status-message.model.js';

/**
 * Interface CurrentStatusMessage
 *
 * @description
 * The status message of an account, read or just saved, with the version of the status message
 * of the account that its `ETag` carries.
 */
export interface CurrentStatusMessage {
  // #region Properties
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
   * Version of the status message of the account, `0` before its first change; an expiry does not
   * move it.
   *
   * @type {number}
   * @readonly
   */
  readonly version: number;
  // #endregion
}
