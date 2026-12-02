import type { ImportDocument } from '../../../../models/imports/import-document.model.js';
import type { ImportRegistry } from '../../../../ports/outbound/task-service/imports/import-registry.port.js';

/** `cancelImport`: cancels an import before its write begins. */
export class CancelImport {
  // #region Constructor
  /** Binds the task-service port. */
  public constructor(private readonly registry: ImportRegistry) {}
  // #endregion

  // #region Methods
  /** Relays the cancellation once, with the optional `If-Match`. */
  public execute(importId: string, ifMatch: string | undefined): Promise<ImportDocument> {
    return this.registry.cancelImport(importId, ifMatch);
  }
  // #endregion
}
