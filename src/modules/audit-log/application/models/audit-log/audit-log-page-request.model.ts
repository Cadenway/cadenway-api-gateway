import type { AuditLogFilter } from './audit-log-filter.model.js';

/**
 * Interface AuditLogPageRequest
 *
 * @description
 * One page of the audit log: the filters, the opaque cursor of the previous page, relayed
 * unchanged, and the page size.
 */
export interface AuditLogPageRequest extends AuditLogFilter {
  // #region Properties
  /** Opaque cursor of the previous page. */
  readonly cursor?: string;

  /** Page size, 1 to 100. */
  readonly limit: number;
  // #endregion
}
