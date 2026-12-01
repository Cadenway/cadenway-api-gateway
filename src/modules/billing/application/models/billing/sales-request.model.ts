/** What the owner sends to the sales team about the Enterprise plan; every member is optional. */
export interface SalesRequest {
  // #region Properties
  /** The plan asked about. */
  readonly plan?: 'enterprise';

  /** Expected number of members. */
  readonly teamSize?: number;

  /** Free text for the sales team. */
  readonly message?: string;

  /** Address the sales team answers. */
  readonly contactEmail?: string;
  // #endregion
}
