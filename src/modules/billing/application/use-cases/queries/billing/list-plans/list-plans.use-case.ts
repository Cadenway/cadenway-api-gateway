import type { PlansPort } from '../../../../ports/outbound/billing/plans/plans.port.js';

/** Reads the plan catalog for any signed-in session. */
export class ListPlans {
  // #region Constructor
  /** Binds the catalog source. */
  public constructor(private readonly plans: PlansPort) {}
  // #endregion

  // #region Methods
  /** Resolves the validated catalog. */
  public execute(): Promise<object> {
    return this.plans.list();
  }
  // #endregion
}
