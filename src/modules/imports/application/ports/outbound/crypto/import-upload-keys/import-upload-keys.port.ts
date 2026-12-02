import type { ImportUploadDeclaration } from '../../../../models/imports/import-upload-declaration.model.js';

/**
 * Derives the `Idempotency-Key` of a reservation the caller sent without one, so that the
 * retries of one declaration replay one reservation instead of filling the caller's five unused
 * reservations. The key depends only on the verified user and organization, the declaration and
 * a ten-minute UTC window; it is never a key a client chose and is never logged.
 */
export interface ImportUploadKeys {
  // #region Methods
  /** The derived key of a declaration of the current user, in the current organization. */
  derive(declaration: ImportUploadDeclaration): string;
  // #endregion
}
