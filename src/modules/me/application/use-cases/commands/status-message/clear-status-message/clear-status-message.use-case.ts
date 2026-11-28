import type { ClearStatusMessageInput } from './clear-status-message.input.js';
import type { StatusMessageCleared } from '../../../../models/status-message/status-message-cleared.model.js';
import type { IdentityStatusMessages } from '../../../../ports/outbound/identity/status-message/identity-status-messages.port.js';

/**
 * Class ClearStatusMessage
 *
 * @description
 * Removes the status message of the account of the verified session through Identity, which
 * checks the version and emits `user.status-message-changed.v1` when a current message is removed.
 */
export class ClearStatusMessage {
  // #region Properties
  /**
   * Property identity
   *
   * @description
   * The owning capability port for Identity.
   *
   * @type {IdentityStatusMessages}
   * @readonly
   */
  private readonly identity: IdentityStatusMessages;
  // #endregion

  // #region Constructor
  /**
   * Constructor
   *
   * @description
   * Binds the Identity port for the application operation.
   *
   * @param {IdentityStatusMessages} identity - Identity capability port.
   * @constructor
   */
  public constructor(identity: IdentityStatusMessages) {
    this.identity = identity;
  }
  // #endregion

  // #region Methods
  /**
   * Method execute
   *
   * @description
   * Clears the message of the account of the session.
   *
   * @param {ClearStatusMessageInput} input - Account and `If-Match`.
   * @returns {Promise<StatusMessageCleared>} The `ETag` of the version after the clear.
   */
  public execute(input: ClearStatusMessageInput): Promise<StatusMessageCleared> {
    return this.identity.clearStatusMessage(input.userId, input.ifMatch);
  }
  // #endregion
}
