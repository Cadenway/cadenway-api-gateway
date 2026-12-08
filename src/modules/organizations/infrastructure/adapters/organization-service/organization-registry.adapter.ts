import type { OrganizationRegistry } from '../../../application/ports/outbound/organization-service/organizations/organization-registry.port.js';
import type { CreateOrganizationInput } from '../../../application/use-cases/commands/organizations/create-organization/create-organization.input.js';
import type { OrganizationServiceClient } from '../../../../../clients/organization-service.client.js';

/**
 * Function toOrganizationCreation
 *
 * @description
 * Maps a creation to the internal `OrganizationCreation`, member by member: the key, when there is
 * one, travels as a header, never in the body.
 *
 * @param {CreateOrganizationInput} creation - The organization to create.
 * @returns {Parameters<OrganizationServiceClient['createOrganization']>[0]} The internal body.
 */
function toOrganizationCreation(
  creation: CreateOrganizationInput,
): Parameters<OrganizationServiceClient['createOrganization']>[0] {
  return {
    name: creation.name,
    ...(creation.slug === undefined ? {} : { slug: creation.slug }),
    teamSize: creation.teamSize,
    primaryUse: creation.primaryUse,
    inviteEmails: [...creation.inviteEmails],
  };
}

/**
 * Function createOrganizationRegistryAdapter
 *
 * @description
 * Binds the local port to the validating technical client of organization-service, mapping the
 * creation to the internal `OrganizationCreation` member by member.
 *
 * @param {OrganizationServiceClient} client - Technical HTTP client for organization-service.
 * @returns {OrganizationRegistry} Local adapter for the capability.
 */
export function createOrganizationRegistryAdapter(
  client: OrganizationServiceClient,
): OrganizationRegistry {
  return {
    createOrganization: (creation) => client.createOrganization(toOrganizationCreation(creation)),
    createOrganizationKeyed: async (creation, idempotencyKey) => {
      const { created, idempotencyKeyStatus } = await client.createOrganizationKeyed(
        toOrganizationCreation(creation),
        idempotencyKey,
      );
      return { ...created, idempotencyKeyStatus };
    },
    listMyOrganizations: (page) => client.listMyOrganizations({ ...page }),
    getCurrentOrganization: () => client.getOrganization(),
    updateCurrentOrganization: (changes, ifMatch) =>
      client.updateOrganization({ ...changes }, ifMatch),
  };
}
