import type { ImportReport } from '../../../../models/imports/import-report.model.js';
import type { ImportRegistry } from '../../../../ports/outbound/task-service/imports/import-registry.port.js';

/** `getImportReport`: opens the CSV report of one of the actor's completed imports. */
export class GetImportReport {
  // #region Constructor
  /** Binds the task-service port. */
  public constructor(private readonly registry: ImportRegistry) {}
  // #endregion

  // #region Methods
  /** Opens the report; aborting `signal` cancels the upstream body. */
  public execute(importId: string, signal?: AbortSignal): Promise<ImportReport> {
    return this.registry.openReport(importId, signal);
  }
  // #endregion
}
