import type { CheckoutRequest } from '../../../../models/billing/checkout-request.model.js';
import type { PortalRequest } from '../../../../models/billing/portal-request.model.js';
import type { SalesRequest } from '../../../../models/billing/sales-request.model.js';

/** Checkout, portal, sales and invoice operations authorized for the current organization owner. */
export interface PaymentsPort {
  // #region Methods
  /** Starts or replays the checkout for the given request identity. */
  startCheckout(body: CheckoutRequest, key: string): Promise<object>;

  /** Reads one invoice page for the current owner. */
  listInvoices(query: { readonly cursor?: string; readonly limit: number }): Promise<object>;

  /** Creates one Stripe Billing Portal session; never retried automatically. */
  openPortal(body: PortalRequest): Promise<object>;

  /** Records or replays one sales request for the given request identity. */
  submitSalesRequest(body: SalesRequest, key: string): Promise<object>;
  // #endregion
}
