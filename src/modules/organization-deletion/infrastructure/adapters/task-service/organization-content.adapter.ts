import type { OrganizationContent } from '../../../application/ports/outbound/task-service/organization-content/organization-content.port.js';
import type { TaskServiceClient } from '../../../../../clients/task-service.client.js';

/**
 * Function createOrganizationContentAdapter
 *
 * @description
 * Binds the content counts port to `getOrganizationCountsInternal` of the validating technical
 * client of task-service, signed for the user and organization of the request.
 *
 * @param {TaskServiceClient} client - Technical HTTP client for task-service.
 * @returns {OrganizationContent} Local adapter for the capability.
 */
export function createOrganizationContentAdapter(client: TaskServiceClient): OrganizationContent {
  return {
    countContent: async (signal) => {
      const counts = await client.getOrganizationCounts(signal);
      return { spaces: counts.spaces, tasks: counts.tasks };
    },
  };
}
