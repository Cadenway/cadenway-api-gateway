import type { ImportDocument } from '../../../../models/imports/import-document.model.js';
import type { ImportRegistry } from '../../../../ports/outbound/task-service/imports/import-registry.port.js';

/** `startImport`: starts a ready import with its status and member mapping. */
export class StartImport {
  // #region Constructor
  /** Binds the task-service port. */
  public constructor(private readonly registry: ImportRegistry) {}
  // #endregion

  // #region Methods
  /** Relays the mapping once, with the optional `If-Match`. */
  public execute(
    importId: string,
    mapping: ImportDocument,
    ifMatch: string | undefined,
  ): Promise<ImportDocument> {
    return this.registry.startImport(importId, mapping, ifMatch);
  }
  // #endregion
}
