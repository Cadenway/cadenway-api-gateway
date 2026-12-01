import type { StoredAttachmentPage } from '../../../../models/attachment/stored-attachment-page.model.js';

/**
 * The live decisions behind `GET /v1/attachments/largest`: the current role from
 * organization-service, one storage-service page and the task visibility of task-service, each
 * in the verified user and organization of the request.
 */
export interface LargestAttachmentRegistry {
  // #region Methods
  /**
   * Checks that the caller is a current owner or admin of the organization.
   *
   * @throws {ProblemException} `403 organization.role-forbidden` for another role.
   */
  authorize(): Promise<void>;

  /**
   * Reads one page of the ready attachments, largest first.
   *
   * @throws {ProblemException} `400 request.invalid` on `query.cursor` when storage-service
   * refuses the opened cursor.
   */
  list(cursor: string | undefined, limit: number): Promise<StoredAttachmentPage>;

  /**
   * Decides which of at most 100 distinct task keys the caller reads now, in one call.
   *
   * @throws {ProblemException} `503 task.visibility-unavailable` when task-service cannot decide.
   */
  visibleTaskKeys(taskKeys: readonly string[]): Promise<ReadonlySet<string>>;
  // #endregion
}
