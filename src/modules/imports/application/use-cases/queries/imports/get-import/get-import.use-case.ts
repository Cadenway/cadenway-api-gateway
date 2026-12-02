import type { ImportDocument } from '../../../../models/imports/import-document.model.js';
import type { ImportRegistry } from '../../../../ports/outbound/task-service/imports/import-registry.port.js';

/** `getImport`: reads one of the actor's imports. */
export class GetImport {
  // #region Constructor
  /** Binds the task-service port. */
  public constructor(private readonly registry: ImportRegistry) {}
  // #endregion

  // #region Methods
  /** Relays the read. */
  public execute(importId: string): Promise<ImportDocument> {
    return this.registry.getImport(importId);
  }
  // #endregion
}
