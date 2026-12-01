import { ProblemException } from '@cadenway/nest-common';

import type { CheckoutRequest } from '../../../application/models/billing/checkout-request.model.js';
import type { PortalRequest } from '../../../application/models/billing/portal-request.model.js';
import type { SalesRequest } from '../../../application/models/billing/sales-request.model.js';
import type { PaymentsPort } from '../../../application/ports/outbound/billing/payments/payments.port.js';
import {
  requireCurrentOwner,
  sanitizedFailure,
  type CurrentMembershipReader,
} from './owner-authority.js';

/** The generated Billing operations needed by the payment capability. */
export interface BillingPaymentsClient {
  // #region Methods
  /** Sends the current owner's checkout request once. */
  startCheckout(body: CheckoutRequest, key: string): Promise<object>;

  /** Reads a page of the current owner's invoices. */
  listInvoices(query: { readonly cursor?: string; readonly limit: number }): Promise<object>;

  /** Creates one Billing Portal session, never retried. */
  openPortal(body: PortalRequest): Promise<object>;

  /** Sends the current owner's sales request once. */
  submitSalesRequest(body: SalesRequest, key: string): Promise<object>;
  // #endregion
}

/**
 * The Billing client errors the payment routes declare, by status. They are relayed with their
 * code only: none of them carries public details.
 */
const RELAYED: readonly (readonly [400 | 409 | 422, readonly string[]])[] = [
  [400, ['billing.invalid-cursor']],
  [
    409,
    [
      'billing.subscription-active',
      'billing.checkout-in-progress',
      'billing.price-unavailable',
      'billing.customer-missing',
      'billing.contact-email-required',
      'idempotency.request-in-progress',
    ],
  ],
  [422, ['idempotency.key-reused']],
];

/** Enforces current ownership for each Billing request, including checkout and sales retries. */
export function createPaymentsAdapter(
  organizations: CurrentMembershipReader,
  billing: BillingPaymentsClient,
): PaymentsPort {
  async function call(operation: () => Promise<object>): Promise<object> {
    await requireCurrentOwner(organizations);
    try {
      return await operation();
    } catch (error: unknown) {
      if (error instanceof ProblemException) {
        const { status, code } = error.problem;
        const relayed = RELAYED.find(
          ([declared, codes]) => declared === status && codes.includes(code),
        );
        if (relayed !== undefined) {
          throw new ProblemException({ status: relayed[0], code });
        }
      }
      throw sanitizedFailure(error);
    }
  }

  return {
    startCheckout: (body, key) => call(() => billing.startCheckout(body, key)),
    listInvoices: (query) => call(() => billing.listInvoices(query)),
    openPortal: (body) => call(() => billing.openPortal(body)),
    submitSalesRequest: (body, key) => call(() => billing.submitSalesRequest(body, key)),
  };
}
