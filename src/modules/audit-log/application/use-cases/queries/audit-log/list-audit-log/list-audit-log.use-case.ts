import type { AuditLogPageRequest } from '../../../../models/audit-log/audit-log-page-request.model.js';
import type { OrganizationServiceDocument } from '../../../../models/organization-service/organization-service-document.model.js';
import type { AuditLogRegistry } from '../../../../ports/outbound/organization-service/audit-log/audit-log-registry.port.js';

/** Reads one page of the audit log of the current organization. */
export class ListAuditLog {
  // #region Constructor
  /** Binds the audit log of organization-service. */
  public constructor(private readonly registry: AuditLogRegistry) {}
  // #endregion

  // #region Methods
  /** Relays the filters and the cursor unchanged; organization-service decides the role rule. */
  public execute(request: AuditLogPageRequest): Promise<OrganizationServiceDocument> {
    return this.registry.listAuditLog(request);
  }
  // #endregion
}
