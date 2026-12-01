import { getOrganizationContext, ProblemException } from '@cadenway/nest-common';

import {
  ORGANIZATION_SERVICE,
  type OrganizationServiceClient,
} from '../../../../../../clients/organization-service.client.js';
import {
  STORAGE_SERVICE,
  type StorageServiceClient,
} from '../../../../../../clients/storage-service.client.js';
import {
  TASK_SERVICE,
  type TaskServiceClient,
} from '../../../../../../clients/task-service.client.js';
import type { LargestAttachmentRegistry } from '../../../../application/ports/outbound/storage-service/attachment/largest-attachment-registry.port.js';

/** `503 upstream.failed` for an answer outside the internal contract of a service. */
function outsideContract(service: string): ProblemException {
  return new ProblemException({
    status: 503,
    code: 'upstream.failed',
    detail: 'A service this request depends on is not available.',
    details: { service },
  });
}

/**
 * Binds the largest attachments registry to the signed clients of organization-service,
 * storage-service and task-service; each call carries the verified user and organization.
 *
 * - The role is the one organization-service answers now for the organization of the context;
 *   an answer about another organization is `503 upstream.failed`.
 * - A `400` of storage-service can only be about the cursor the gateway opened (the public
 *   validator already bounds `limit`), so it is the public `400 request.invalid` of an invalid
 *   cursor, without the details of storage-service. A page larger than the requested limit is
 *   outside the contract.
 * - Any failure of the visibility decision, whatever its cause, means task-service cannot decide:
 *   `503 task.visibility-unavailable`, so that no item leaves without a decision.
 */
export function createLargestAttachmentRegistry(
  organizations: Pick<OrganizationServiceClient, 'getOrganization'>,
  storage: Pick<StorageServiceClient, 'listLargestAttachments'>,
  tasks: Pick<TaskServiceClient, 'getTaskVisibility'>,
): LargestAttachmentRegistry {
  return {
    async authorize() {
      const organization = await organizations.getOrganization();
      const current = getOrganizationContext()?.organizationId;
      if (organization.id.toLowerCase() !== current?.toLowerCase()) {
        throw outsideContract(ORGANIZATION_SERVICE);
      }
      if (organization.role !== 'owner' && organization.role !== 'admin') {
        throw new ProblemException({ status: 403, code: 'organization.role-forbidden' });
      }
    },

    async list(cursor, limit) {
      let page: Awaited<ReturnType<StorageServiceClient['listLargestAttachments']>>;
      try {
        page = await storage.listLargestAttachments(
          cursor === undefined ? { limit } : { cursor, limit },
        );
      } catch (error) {
        if (
          error instanceof ProblemException &&
          error.problem.status === 400 &&
          error.problem.code === 'request.invalid' &&
          cursor !== undefined
        ) {
          throw new ProblemException({
            status: 400,
            code: 'request.invalid',
            detail: 'The request does not match its contract.',
            details: { issues: [{ in: 'query', path: 'cursor', code: 'invalid_cursor' }] },
            cause: error,
          });
        }
        throw error;
      }
      if (page.items.length > limit) {
        throw outsideContract(STORAGE_SERVICE);
      }
      return page;
    },

    async visibleTaskKeys(taskKeys) {
      try {
        return new Set(await tasks.getTaskVisibility(taskKeys));
      } catch (error) {
        if (error instanceof ProblemException) {
          throw new ProblemException({
            status: 503,
            code: 'task.visibility-unavailable',
            details: { service: TASK_SERVICE },
            cause: error,
          });
        }
        throw error;
      }
    },
  };
}
