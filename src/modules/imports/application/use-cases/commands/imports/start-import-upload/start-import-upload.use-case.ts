import type { ImportDocument } from '../../../../models/imports/import-document.model.js';
import type { ImportUploadDeclaration } from '../../../../models/imports/import-upload-declaration.model.js';
import type { ImportUploadKeys } from '../../../../ports/outbound/crypto/import-upload-keys/import-upload-keys.port.js';
import type { ImportSourceTransfers } from '../../../../ports/outbound/storage-service/import-sources/import-source-transfers.port.js';
import type { ImportRegistry } from '../../../../ports/outbound/task-service/imports/import-registry.port.js';

/**
 * `startImportUpload`: task-service reserves the upload for the actor first (it refuses a guest,
 * a sixth unused reservation, an oversized file or a mismatched type), then storage-service signs
 * the transfer of exactly that reservation. Storage is never called for a refused reservation.
 *
 * The reservation always carries an `Idempotency-Key`: the client's, unchanged, or else one
 * derived from the user, the organization, the declaration and a ten-minute window. A replay
 * gets the original reservation, which Storage signs again with its original expiry, so retries
 * after a Storage outage never fill the caller's five unused reservations.
 */
export class StartImportUpload {
  // #region Constructor
  /** Binds the task-service, storage-service and key derivation ports. */
  public constructor(
    private readonly registry: ImportRegistry,
    private readonly transfers: ImportSourceTransfers,
    private readonly keys: ImportUploadKeys,
  ) {}
  // #endregion

  // #region Methods
  /** Reserves, then signs; resolves with the signed transfer. */
  public async execute(
    declaration: ImportUploadDeclaration,
    key: string | undefined,
  ): Promise<ImportDocument> {
    const reservation = await this.registry.reserveUpload(
      { ...declaration },
      key ?? this.keys.derive(declaration),
    );
    return this.transfers.sign(reservation);
  }
  // #endregion
}
