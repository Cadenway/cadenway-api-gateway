import type { ImportDocument } from '../../../../models/imports/import-document.model.js';
import type { ImportReport } from '../../../../models/imports/import-report.model.js';
import type { ImportUploadReservation } from '../../../../models/imports/import-upload-reservation.model.js';

/**
 * The import operations of task-service, for the verified user in the current organization.
 * task-service decides every rule (guests, edit on the space, one active import, mappings); a
 * failure is the problem of the internal call, translated by the route.
 */
export interface ImportRegistry {
  // #region Methods
  /** Reserves the upload of a declared file; a matching `Idempotency-Key` replays it. */
  reserveUpload(
    declaration: ImportDocument,
    key: string | undefined,
  ): Promise<ImportUploadReservation>;

  /** Creates an import from a reserved upload; a matching `Idempotency-Key` replays it. */
  createImport(creation: ImportDocument, key: string | undefined): Promise<ImportDocument>;

  /** Lists one page of the actor's imports. */
  listImports(query: ImportDocument): Promise<ImportDocument>;

  /** Reads one of the actor's imports. */
  getImport(importId: string): Promise<ImportDocument>;

  /** Sends a ready import back to its analysis with other column fields. */
  remapColumns(
    importId: string,
    columns: ImportDocument,
    ifMatch: string | undefined,
  ): Promise<ImportDocument>;

  /** Starts a ready import with its mapping. */
  startImport(
    importId: string,
    mapping: ImportDocument,
    ifMatch: string | undefined,
  ): Promise<ImportDocument>;

  /** Cancels an import before it writes. */
  cancelImport(importId: string, ifMatch: string | undefined): Promise<ImportDocument>;

  /** Opens the CSV report of a completed import. */
  openReport(importId: string, signal?: AbortSignal): Promise<ImportReport>;
  // #endregion
}
