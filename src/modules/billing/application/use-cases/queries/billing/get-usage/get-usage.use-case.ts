import type { UsagePort } from '../../../../ports/outbound/billing/usage/usage.port.js';

/** Reads the monthly usage counters of the selected organization for its current owner. */
export class GetUsage {
  // #region Constructor
  /** Binds the owner-verified usage source. */
  public constructor(private readonly usage: UsagePort) {}
  // #endregion

  // #region Methods
  /** Resolves the authorized counters. */
  public execute(): Promise<object> {
    return this.usage.read();
  }
  // #endregion
}
