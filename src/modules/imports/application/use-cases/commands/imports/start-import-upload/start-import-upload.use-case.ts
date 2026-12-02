import type { ImportDocument } from '../../../../models/imports/import-document.model.js';
import type { ImportSourceTransfers } from '../../../../ports/outbound/storage-service/import-sources/import-source-transfers.port.js';
import type { ImportRegistry } from '../../../../ports/outbound/task-service/imports/import-registry.port.js';

/**
 * `startImportUpload`: task-service reserves the upload for the actor first (it refuses a guest,
 * a sixth unused reservation, an oversized file or a mismatched type), then storage-service signs
 * the transfer of exactly that reservation. Storage is never called for a refused reservation. A
 * replay with the same `Idempotency-Key` gets the original reservation, which Storage signs again
 * with its original expiry.
 */
export class StartImportUpload {
  // #region Constructor
  /** Binds the task-service and storage-service ports. */
  public constructor(
    private readonly registry: ImportRegistry,
    private readonly transfers: ImportSourceTransfers,
  ) {}
  // #endregion

  // #region Methods
  /** Reserves, then signs; resolves with the signed transfer. */
  public async execute(
    declaration: ImportDocument,
    key: string | undefined,
  ): Promise<ImportDocument> {
    const reservation = await this.registry.reserveUpload(declaration, key);
    return this.transfers.sign(reservation);
  }
  // #endregion
}
