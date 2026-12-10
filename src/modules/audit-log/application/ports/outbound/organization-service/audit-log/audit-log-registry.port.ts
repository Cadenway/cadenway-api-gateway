import type { AuditLogExportRequest } from '../../../../models/audit-log/audit-log-export-request.model.js';
import type { AuditLogFile } from '../../../../models/audit-log/audit-log-file.model.js';
import type { AuditLogPageRequest } from '../../../../models/audit-log/audit-log-page-request.model.js';
import type { OrganizationServiceDocument } from '../../../../models/organization-service/organization-service-document.model.js';

/**
 * Interface AuditLogRegistry
 *
 * @description
 * Outgoing port of the audit log routes: the audit log organization-service keeps for the
 * organization of the internal token, read as the user of the current organization context.
 * organization-service decides who may read it (owner and admins) and what it holds.
 *
 * Every method rejects with a `ProblemException`: the client error of organization-service with
 * its `code` and `details`, or `503 upstream.*` when it cannot answer, answers outside its
 * contract or does not serve the route yet (`upstream.unavailable` with a retry delay).
 */
export interface AuditLogRegistry {
  // #region Methods
  /**
   * Method listAuditLog
   *
   * @description
   * `GET /internal/v1/audit-log`: one page of entries, the most recent first.
   *
   * @param {AuditLogPageRequest} request - Filters, cursor and page size.
   * @returns {Promise<OrganizationServiceDocument>} The page, with the retention of the log.
   */
  listAuditLog(request: AuditLogPageRequest): Promise<OrganizationServiceDocument>;

  /**
   * Method openAuditLogExport
   *
   * @description
   * `GET /internal/v1/audit-log/export`: the whole filtered log as CSV, refused before its first
   * byte beyond 10,000 entries, with its headers and labels in the language of the request.
   *
   * @param {AuditLogExportRequest} request - The filters and the optional language.
   * @param {AbortSignal} signal - Aborts the download when the client goes away.
   * @returns {Promise<AuditLogFile>} The file, its body still to read.
   */
  openAuditLogExport(request: AuditLogExportRequest, signal: AbortSignal): Promise<AuditLogFile>;
  // #endregion
}
