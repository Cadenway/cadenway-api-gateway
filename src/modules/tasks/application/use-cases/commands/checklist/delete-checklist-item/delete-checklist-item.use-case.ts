import type { TaskRegistry } from '../../../../ports/outbound/task-service/tasks/task-registry.port.js';

/**
 * Class DeleteChecklistItem
 *
 * @description
 * Removes an item of the checklist of a task. Forwards `DELETE /internal/v1/tasks/{taskKey}/checklist-items/{checklistItemId}` to task-service, which decides everything about it.
 */
export class DeleteChecklistItem {
  // #region Properties
  /**
   * Property taskRegistry
   *
   * @description
   * The tasks of task-service.
   *
   * @type {TaskRegistry}
   * @readonly
   */
  private readonly taskRegistry: TaskRegistry;
  // #endregion

  // #region Constructor
  /**
   * Constructor
   *
   * @description
   * Binds the outbound port of the operation.
   *
   * @param {TaskRegistry} taskRegistry - The tasks of task-service.
   * @constructor
   */
  public constructor(taskRegistry: TaskRegistry) {
    this.taskRegistry = taskRegistry;
  }
  // #endregion

  // #region Methods
  /**
   * Method execute
   *
   * @description
   * Removes an item of the checklist of a task.
   *
   * @param {string} taskKey - Key of the task.
   * @param {string} checklistItemId - Id of the checklist item.
   * @param {string | undefined} ifMatch - `If-Match` of the public request.
   * @returns {Promise<number>} The version of the task after the change.
   */
  public execute(
    taskKey: string,
    checklistItemId: string,
    ifMatch: string | undefined,
  ): Promise<number> {
    return this.taskRegistry.deleteChecklistItem(taskKey, checklistItemId, ifMatch);
  }
  // #endregion
}
