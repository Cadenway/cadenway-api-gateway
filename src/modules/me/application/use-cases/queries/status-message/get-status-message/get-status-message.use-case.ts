import type { CurrentStatusMessage } from '../../../../models/status-message/current-status-message.model.js';
import type { IdentityStatusMessages } from '../../../../ports/outbound/identity/status-message/identity-status-messages.port.js';

/**
 * Class GetStatusMessage
 *
 * @description
 * Reads the status message of the account of the verified session through Identity, which
 * computes its expiry at the read.
 */
export class GetStatusMessage {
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
   * Reads the status message of the account of the session.
   *
   * @param {string} userId - Id of the account, as the introspection returned it.
   * @returns {Promise<CurrentStatusMessage>} The current message and its version.
   */
  public execute(userId: string): Promise<CurrentStatusMessage> {
    return this.identity.getStatusMessage(userId);
  }
  // #endregion
}
