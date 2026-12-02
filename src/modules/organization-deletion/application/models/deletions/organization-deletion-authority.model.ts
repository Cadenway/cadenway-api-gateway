/**
 * Interface OrganizationDeletionAuthority
 *
 * @description
 * What the gateway knows of the caller before it schedules the deletion of the current
 * organization: the role and the session the introspection returned.
 */
export interface OrganizationDeletionAuthority {
  // #region Properties
  /** Role of the caller in the current organization, from the introspection. */
  readonly role: string | null;

  /** Id of the session of the request. */
  readonly sessionId: string;
  // #endregion
}
