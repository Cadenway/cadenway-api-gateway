import type { SalesRequest } from '../../../../models/billing/sales-request.model.js';
import type { PaymentsPort } from '../../../../ports/outbound/billing/payments/payments.port.js';

/** Sends the current organization owner's request about the Enterprise plan to Billing. */
export class SubmitSalesRequest {
  // #region Constructor
  /** Binds the payment source. */
  public constructor(private readonly payments: PaymentsPort) {}
  // #endregion

  // #region Methods
  /** Forwards the validated request and its idempotency key; Billing owns the replay. */
  public execute(body: SalesRequest, key: string): Promise<object> {
    return this.payments.submitSalesRequest(body, key);
  }
  // #endregion
}
