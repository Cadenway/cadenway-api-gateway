import type { AccountStatusMessages } from '../../../application/ports/outbound/identity-service/status-messages/account-status-messages.port.js';
import type { IdentityServiceClient } from '../../../../../clients/identity-service.client.js';

/**
 * Function createAccountStatusMessagesAdapter
 *
 * @description
 * Binds the status message port of the member reads to the validating technical client of
 * identity-service, which signs the lookup as the user and organization of the request.
 *
 * @param {IdentityServiceClient} client - Technical HTTP client for identity-service.
 * @returns {AccountStatusMessages} Local adapter for the capability.
 */
export function createAccountStatusMessagesAdapter(
  client: IdentityServiceClient,
): AccountStatusMessages {
  return {
    lookup: (userIds) => client.lookupStatusMessages(userIds),
  };
}
