/** The plan catalog, which holds no organization data and needs no role. */
export interface PlansPort {
  // #region Methods
  /** Reads the validated catalog of plans, limits, features and prices. */
  list(): Promise<object>;
  // #endregion
}
