import type { AuditLogFile } from '../../../../models/audit-log/audit-log-file.model.js';
import type { AuditLogExportRequest } from '../../../../models/audit-log/audit-log-export-request.model.js';
import type { AuditLogRegistry } from '../../../../ports/outbound/organization-service/audit-log/audit-log-registry.port.js';

/** Opens the CSV export of the audit log of the current organization. */
export class ExportAuditLog {
  // #region Constructor
  /** Binds the audit log of organization-service. */
  public constructor(private readonly registry: AuditLogRegistry) {}
  // #endregion

  // #region Methods
  /** Opens the file organization-service streams; its body is read by the caller. */
  public execute(request: AuditLogExportRequest, signal: AbortSignal): Promise<AuditLogFile> {
    return this.registry.openAuditLogExport(request, signal);
  }
  // #endregion
}
