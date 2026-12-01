/**
 * Interface AuditLogFile
 *
 * @description
 * The CSV export of the audit log as organization-service streams it: the safe filename it chose
 * and the bytes, read as they come. Ending the iteration early cancels the upstream body.
 */
export interface AuditLogFile {
  // #region Properties
  /** Basename of the file, `<slug>-audit-log-<YYYY-MM-DD>.csv`. */
  readonly filename: string;

  /** The UTF-8 CSV bytes. */
  readonly content: AsyncIterable<Uint8Array>;
  // #endregion
}
