import type { InvitationLinkRegistry } from '../../../application/ports/outbound/organization-service/invitation-links/invitation-link-registry.port.js';
import type { OrganizationServiceClient } from '../../../../../clients/organization-service.client.js';

/**
 * Function createInvitationLinkRegistryAdapter
 *
 * @description
 * Binds the invitation link port to the validating technical client of organization-service.
 *
 * @param {OrganizationServiceClient} client - Technical HTTP client for organization-service.
 * @returns {InvitationLinkRegistry} Local adapter for the capability.
 */
export function createInvitationLinkRegistryAdapter(
  client: OrganizationServiceClient,
): InvitationLinkRegistry {
  return {
    getInvitationLink: () => client.getInvitationLink(),
    createInvitationLink: (settings, idempotencyKey) =>
      client.createInvitationLink(
        {
          ...(settings.role === undefined ? {} : { role: settings.role }),
          ...(settings.validityDays === undefined ? {} : { validityDays: settings.validityDays }),
          ...(settings.allowedEmailDomain === undefined
            ? {}
            : { allowedEmailDomain: settings.allowedEmailDomain }),
        },
        idempotencyKey,
      ),
    disableInvitationLink: () => client.disableInvitationLink(),
    regenerateInvitationLink: (idempotencyKey) => client.regenerateInvitationLink(idempotencyKey),
    inspectInvitationLink: (token) => client.inspectInvitationLink(token),
    acceptInvitationLink: (userId, token) => client.acceptInvitationLink(userId, token),
  };
}
