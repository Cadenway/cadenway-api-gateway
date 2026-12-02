import type { IdentityServiceClient } from '../../../../../clients/identity-service.client.js';
import type { Client } from '../../../application/models/sign-in-providers/client.model.js';
import type { SignInProviderRegistry } from '../../../application/ports/outbound/identity/sign-in-providers/sign-in-provider-registry.port.js';

/** Copies the browser member by member, so that only the members of the internal contract travel. */
function internalClient(client: Client): Client {
  return { ipAddress: client.ipAddress, userAgent: client.userAgent };
}

/**
 * Binds the local port to the validating technical client of identity-service. The account
 * travels in the path, the session of the request, the receipt and the browser in the body,
 * rebuilt member by member.
 *
 * @param client - Technical HTTP client for Identity.
 * @returns The adapter of the capability.
 */
export function createSignInProviderRegistryAdapter(
  client: IdentityServiceClient,
): SignInProviderRegistry {
  return {
    listEnabled: () => client.listEnabledSignInProviders(),
    listLinked: (input) => client.listLinkedSignInProviders(input.userId),
    startLink: (input) =>
      client.startSignInProviderLink(input.userId, {
        sessionId: input.sessionId,
        provider: input.provider,
      }),
    finishLink: (input) =>
      client.finishSignInProviderLink(input.userId, {
        sessionId: input.sessionId,
        receipt: input.receipt,
        client: internalClient(input.client),
      }),
    unlink: (input) =>
      client.unlinkSignInProvider(input.userId, input.provider, {
        sessionId: input.sessionId,
        client: internalClient(input.client),
      }),
  };
}
