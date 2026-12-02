import type { ImportDocument } from '../../../../models/imports/import-document.model.js';
import type { ImportRegistry } from '../../../../ports/outbound/task-service/imports/import-registry.port.js';

/** `listImports`: one page of the actor's imports in the current organization, newest first. */
export class ListImports {
  // #region Constructor
  /** Binds the task-service port. */
  public constructor(private readonly registry: ImportRegistry) {}
  // #endregion

  // #region Methods
  /** Relays the cursor and the page size. */
  public execute(query: ImportDocument): Promise<ImportDocument> {
    return this.registry.listImports(query);
  }
  // #endregion
}
