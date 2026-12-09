import type { AuditLogFilter } from './audit-log-filter.model.js';

/**
 * Interface AuditLogExportRequest
 *
 * @description
 * The CSV export of the audit log: the filters and the optional BCP 47 language of the headers
 * and labels, relayed unchanged. organization-service decides the language of the file; the
 * gateway decides nothing on the tag.
 */
export interface AuditLogExportRequest extends AuditLogFilter {
  // #region Properties
  /** BCP 47 tag of the language of the CSV headers and labels; English when absent. */
  readonly language?: string;
  // #endregion
}
