/**
 * Interface OrganizationContentCounts
 *
 * @description
 * The spaces and tasks the deletion removes, as task-service counts them for the whole
 * organization, including what the owner does not see.
 */
export interface OrganizationContentCounts {
  // #region Properties
  /** Spaces that are not in the trash. */
  readonly spaces: number;

  /** Tasks that are not in the trash, subtasks and archived tasks included. */
  readonly tasks: number;
  // #endregion
}
