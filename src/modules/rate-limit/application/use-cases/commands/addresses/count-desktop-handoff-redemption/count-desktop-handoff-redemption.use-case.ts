import type { RequestAllowance } from '../../../../models/requests/request-allowance.model.js';
import type { RequestCounter } from '../../../../ports/outbound/counters/requests/request-counter.port.js';
import type { AddressPseudonymizer } from '../../../../ports/outbound/pseudonyms/addresses/address-pseudonymizer.port.js';

/**
 * Counts one redemption of a desktop handoff code against the quota of its client address:
 * 10 per minute per address, apart from the 60 requests per minute of the other routes without a
 * credential. The counter is keyed by `desktop-handoff-redemption:` and the pseudonym of the
 * address, never the address itself.
 */
export class CountDesktopHandoffRedemption {
  // #region Constructor
  /** Binds the counter of the redemptions and the address pseudonymizer. */
  public constructor(
    private readonly counter: RequestCounter,
    private readonly pseudonymizer: AddressPseudonymizer,
  ) {}
  // #endregion

  // #region Methods
  /** Counts the redemption before its body is read or the code reaches identity-service. */
  public execute(clientAddress: string): Promise<RequestAllowance> {
    return this.counter.consume(
      `desktop-handoff-redemption:${this.pseudonymizer.pseudonymize(clientAddress)}`,
    );
  }
  // #endregion
}
