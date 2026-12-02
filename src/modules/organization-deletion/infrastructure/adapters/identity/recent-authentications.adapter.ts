import type { RecentAuthentications } from '../../../application/ports/outbound/identity/recent-authentications/recent-authentications.port.js';
import type { IdentityServiceClient } from '../../../../../clients/identity-service.client.js';

/**
 * Function createRecentAuthenticationsAdapter
 *
 * @description
 * Binds the recent authentication port to the validating technical client of identity-service,
 * which signs the call for the user without an organization or a role.
 *
 * @param {IdentityServiceClient} client - Technical HTTP client for identity-service.
 * @returns {RecentAuthentications} Local adapter for the capability.
 */
export function createRecentAuthenticationsAdapter(
  client: IdentityServiceClient,
): RecentAuthentications {
  return {
    requireRecentAuthentication: async (sessionId) => {
      await client.getRecentAuthentication(sessionId);
    },
  };
}
