import type { ImportDocument } from '../../../../models/imports/import-document.model.js';
import type { ImportUploadReservation } from '../../../../models/imports/import-upload-reservation.model.js';

/**
 * The signing of an import file transfer by storage-service, for the verified user in the current
 * organization. Refusals use the codes of the public import routes: `409
 * idempotency.request-in-progress`, `422 import.file-too-large`, `422
 * import.file-type-unsupported` and `422 idempotency.key-reused`; anything else is a `503`.
 */
export interface ImportSourceTransfers {
  // #region Methods
  /** Signs, or replays, the transfer of the file task-service reserved. */
  sign(reservation: ImportUploadReservation): Promise<ImportDocument>;
  // #endregion
}
