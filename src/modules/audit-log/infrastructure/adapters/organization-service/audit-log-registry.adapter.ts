import type { ExportAuditLogInternalParams } from '@cadenway/contracts/types/internal/organization-service';

import type { AuditLogRegistry } from '../../../application/ports/outbound/organization-service/audit-log/audit-log-registry.port.js';
import type { AuditLogFilter } from '../../../application/models/audit-log/audit-log-filter.model.js';
import type { OrganizationServiceClient } from '../../../../../clients/organization-service.client.js';

/** The internal filters of a public filter: only the members that are present. */
function toInternalFilter(filter: AuditLogFilter): ExportAuditLogInternalParams {
  return {
    ...(filter.category === undefined ? {} : { category: [...filter.category] }),
    ...(filter.actorId === undefined ? {} : { actorId: filter.actorId }),
    ...(filter.occurredFrom === undefined ? {} : { occurredFrom: filter.occurredFrom }),
    ...(filter.occurredTo === undefined ? {} : { occurredTo: filter.occurredTo }),
  };
}

/**
 * Function createAuditLogRegistryAdapter
 *
 * @description
 * Binds the audit log port to the validating technical client of organization-service.
 *
 * @param {OrganizationServiceClient} client - Technical HTTP client for organization-service.
 * @returns {AuditLogRegistry} Local adapter for the capability.
 */
export function createAuditLogRegistryAdapter(client: OrganizationServiceClient): AuditLogRegistry {
  return {
    listAuditLog: (request) =>
      client.listAuditLog({
        ...toInternalFilter(request),
        ...(request.cursor === undefined ? {} : { cursor: request.cursor }),
        limit: request.limit,
      }),
    openAuditLogExport: (request, signal) =>
      client.openAuditLogExport(
        {
          ...toInternalFilter(request),
          ...(request.language === undefined ? {} : { language: request.language }),
        },
        signal,
      ),
  };
}
