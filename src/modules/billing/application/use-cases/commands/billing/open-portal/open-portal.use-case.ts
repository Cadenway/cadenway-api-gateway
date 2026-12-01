import type { PortalRequest } from '../../../../models/billing/portal-request.model.js';
import type { PaymentsPort } from '../../../../ports/outbound/billing/payments/payments.port.js';

/** Opens a Stripe Billing Portal session for the current organization owner. */
export class OpenPortal {
  // #region Constructor
  /** Binds the payment source. */
  public constructor(private readonly payments: PaymentsPort) {}
  // #endregion

  // #region Methods
  /** Forwards the validated flow and return path once. */
  public execute(body: PortalRequest): Promise<object> {
    return this.payments.openPortal(body);
  }
  // #endregion
}
