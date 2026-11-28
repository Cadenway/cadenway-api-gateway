import type { SetStatusMessageInput } from './set-status-message.input.js';
import type { CurrentStatusMessage } from '../../../../models/status-message/current-status-message.model.js';
import type { IdentityStatusMessages } from '../../../../ports/outbound/identity/status-message/identity-status-messages.port.js';

/**
 * Class SetStatusMessage
 *
 * @description
 * Replaces the status message of the account of the verified session through Identity, which
 * checks the version, trims the text, computes when it is cleared and emits
 * `user.status-message-changed.v1` when something changed.
 */
export class SetStatusMessage {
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
   * Saves the message of the account of the session.
   *
   * @param {SetStatusMessageInput} input - Account, message and `If-Match`.
   * @returns {Promise<CurrentStatusMessage>} The stored message and its version.
   */
  public execute(input: SetStatusMessageInput): Promise<CurrentStatusMessage> {
    return this.identity.setStatusMessage(input.userId, input.message, input.ifMatch);
  }
  // #endregion
}
