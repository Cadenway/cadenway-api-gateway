import type { IdentityStatusMessages } from '../../../application/ports/outbound/identity/status-message/identity-status-messages.port.js';
import type { IdentityServiceClient } from '../../../../../clients/identity-service.client.js';

/**
 * Function createIdentityStatusMessagesAdapter
 *
 * @description
 * Binds the status message port to the validating technical client. The message is rebuilt
 * member by member, so that only the members of the internal contract travel; the account is the
 * one the introspection returned and `If-Match` is relayed unchanged.
 *
 * @param {IdentityServiceClient} client - Technical HTTP client for Identity.
 * @returns {IdentityStatusMessages} Local adapter for the capability.
 */
export function createIdentityStatusMessagesAdapter(
  client: IdentityServiceClient,
): IdentityStatusMessages {
  return {
    getStatusMessage: (userId) => client.getStatusMessage(userId),
    setStatusMessage: (userId, message, ifMatch) =>
      client.setStatusMessage(
        userId,
        { icon: message.icon, text: message.text, clearAfter: message.clearAfter },
        ifMatch,
      ),
    clearStatusMessage: (userId, ifMatch) => client.clearStatusMessage(userId, ifMatch),
  };
}
