import type { ImportDocument } from '../../../../models/imports/import-document.model.js';
import type { ImportRegistry } from '../../../../ports/outbound/task-service/imports/import-registry.port.js';

/** `remapImportColumns`: sends a ready `jira` or `csv` import back to its analysis. */
export class RemapImportColumns {
  // #region Constructor
  /** Binds the task-service port. */
  public constructor(private readonly registry: ImportRegistry) {}
  // #endregion

  // #region Methods
  /** Relays the column fields once, with the optional `If-Match`. */
  public execute(
    importId: string,
    columns: ImportDocument,
    ifMatch: string | undefined,
  ): Promise<ImportDocument> {
    return this.registry.remapColumns(importId, columns, ifMatch);
  }
  // #endregion
}
