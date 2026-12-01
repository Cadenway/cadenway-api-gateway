import type { AuditCategory } from './audit-category.model.js';

/**
 * Interface AuditLogFilter
 *
 * @description
 * The optional filters of the audit log, as the public validator accepted them. organization-service
 * applies them and refuses an inconsistent period; the gateway decides nothing on them.
 */
export interface AuditLogFilter {
  // #region Properties
  /** Categories to keep; every category when absent. */
  readonly category?: readonly AuditCategory[];

  /** The `actor.id` of the entries to keep. */
  readonly actorId?: string;

  /** Keep the entries at or after this instant, ISO 8601. */
  readonly occurredFrom?: string;

  /** Keep the entries strictly before this instant, ISO 8601. */
  readonly occurredTo?: string;
  // #endregion
}
