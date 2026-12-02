import type { ImportDocument } from '../../../../models/imports/import-document.model.js';
import type { ImportRegistry } from '../../../../ports/outbound/task-service/imports/import-registry.port.js';

/** `createImport`: creates an import from the actor's reserved upload, in `analyzing`. */
export class CreateImport {
  // #region Constructor
  /** Binds the task-service port. */
  public constructor(private readonly registry: ImportRegistry) {}
  // #endregion

  // #region Methods
  /** Relays the creation with its optional `Idempotency-Key`. */
  public execute(creation: ImportDocument, key: string | undefined): Promise<ImportDocument> {
    return this.registry.createImport(creation, key);
  }
  // #endregion
}
