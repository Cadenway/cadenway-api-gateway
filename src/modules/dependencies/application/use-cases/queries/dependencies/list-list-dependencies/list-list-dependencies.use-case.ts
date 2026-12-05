import type { DependenciesRegistry } from '../../../../ports/outbound/task-service/dependencies/dependencies-registry.port.js';
import type { TaskServiceDocument } from '../../../../models/task-service/task-service-document.model.js';

/** Relays the list's dependency page to task-service. */
export class ListListDependencies {
  // #region Constructor
  /** Binds the task-service port. */
  public constructor(private readonly registry: DependenciesRegistry) {}
  // #endregion

  // #region Methods
  /** Reads a page of dependencies between the list's tasks. */
  public execute(listId: string, query: TaskServiceDocument): Promise<TaskServiceDocument> {
    return this.registry.listListDependencies(listId, query);
  }
  // #endregion
}
