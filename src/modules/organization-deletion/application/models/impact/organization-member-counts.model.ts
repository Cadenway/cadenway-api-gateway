/**
 * Interface OrganizationMemberCounts
 *
 * @description
 * The people who lose access when the organization is deleted, as organization-service counts
 * them from its own members once it confirmed the owner.
 */
export interface OrganizationMemberCounts {
  // #region Properties
  /** Members that take a seat: the owner, the admins and the members. */
  readonly members: number;

  /** Guests, who take no seat. */
  readonly guests: number;
  // #endregion
}
