import { ProblemException } from '@cadenway/nest-common';
import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';

import { routeNotServed } from '../../../../../../problems/upstream-answer.js';
import type { PaymentsPort } from '../../../../application/ports/outbound/billing/payments/payments.port.js';
import { OpenPortal } from '../../../../application/use-cases/commands/billing/open-portal/open-portal.use-case.js';
import { StartCheckout } from '../../../../application/use-cases/commands/billing/start-checkout/start-checkout.use-case.js';
import { SubmitSalesRequest } from '../../../../application/use-cases/commands/billing/submit-sales-request/submit-sales-request.use-case.js';
import { ListInvoices } from '../../../../application/use-cases/queries/billing/list-invoices/list-invoices.use-case.js';
import { PaymentsController } from './payments.controller.js';

const RECEIPT = {
  id: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d60',
  submittedAt: '2026-11-24T10:15:00Z',
};

function fixture() {
  const payments = {
    startCheckout: vi.fn<PaymentsPort['startCheckout']>(),
    listInvoices: vi.fn<PaymentsPort['listInvoices']>(),
    openPortal: vi.fn<PaymentsPort['openPortal']>(),
    submitSalesRequest: vi.fn<PaymentsPort['submitSalesRequest']>(),
  };
  const controller = new PaymentsController(
    new StartCheckout(payments),
    new ListInvoices(payments),
    new OpenPortal(payments),
    new SubmitSalesRequest(payments),
  );
  const setHeader = vi.fn();
  const response = { setHeader } as unknown as Response;
  return { payments, controller, setHeader, response };
}

function withKeys(...keys: string[]): Request {
  return { headersDistinct: { 'idempotency-key': keys } } as unknown as Request;
}

describe('payments controller', () => {
  it('projects checkout and invoice responses and retains private cache policy', async () => {
    const f = fixture();
    f.payments.startCheckout.mockResolvedValue({
      url: 'https://checkout.example.test/session',
      private: true,
    });
    f.payments.listInvoices.mockResolvedValue({ items: [], nextCursor: null, private: true });
    await expect(
      f.controller.startCheckout(
        {},
        { plan: 'team', interval: 'year' },
        withKeys('request-key'),
        f.response,
      ),
    ).resolves.toEqual({ url: 'https://checkout.example.test/session' });
    await expect(f.controller.listInvoices({ limit: 50 }, f.response)).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
    expect(f.payments.startCheckout).toHaveBeenCalledWith(
      { plan: 'team', interval: 'year' },
      'request-key',
    );
    expect(f.setHeader).toHaveBeenCalledTimes(2);
  });

  it('rejects repeated idempotency keys before calling Billing', async () => {
    const f = fixture();
    await expect(
      f.controller.startCheckout({}, { plan: 'team' }, withKeys('one', 'two'), f.response),
    ).rejects.toMatchObject({ problem: { status: 400, code: 'request.invalid' } });
    await expect(
      f.controller.submitSalesRequest({}, { plan: 'enterprise' }, withKeys(), f.response),
    ).rejects.toMatchObject({ problem: { status: 400, code: 'request.invalid' } });
    expect(f.payments.startCheckout).not.toHaveBeenCalled();
    expect(f.payments.submitSalesRequest).not.toHaveBeenCalled();
  });

  it('relays the price-unavailable checkout conflict', async () => {
    const f = fixture();
    f.payments.startCheckout.mockRejectedValue(
      new ProblemException({ status: 409, code: 'billing.price-unavailable' }),
    );
    await expect(
      f.controller.startCheckout(
        {},
        { plan: 'team', interval: 'month' },
        withKeys('k'),
        f.response,
      ),
    ).rejects.toMatchObject({ problem: { status: 409, code: 'billing.price-unavailable' } });
  });

  it('opens a portal session and keeps only the public URL', async () => {
    const f = fixture();
    f.payments.openPortal.mockResolvedValue({
      url: 'https://billing.stripe.com/p/session/test_x',
      customer: 'cus_private',
    });
    await expect(
      f.controller.openPortal(
        {},
        { flow: 'payment-method-update', returnPath: '/fr/organization/billing' },
        f.response,
      ),
    ).resolves.toEqual({ url: 'https://billing.stripe.com/p/session/test_x' });
    expect(f.setHeader).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
  });

  it('answers a missing Stripe customer and an undeclared portal conflict as the contract says', async () => {
    const f = fixture();
    f.payments.openPortal.mockRejectedValueOnce(
      new ProblemException({ status: 409, code: 'billing.customer-missing' }),
    );
    await expect(
      f.controller.openPortal({}, { flow: 'overview' }, f.response),
    ).rejects.toMatchObject({ problem: { status: 409, code: 'billing.customer-missing' } });
    f.payments.openPortal.mockRejectedValueOnce(
      new ProblemException({ status: 409, code: 'billing.checkout-in-progress' }),
    );
    await expect(
      f.controller.openPortal({}, { flow: 'overview' }, f.response),
    ).rejects.toMatchObject({ problem: { status: 503, code: 'upstream.failed' } });
  });

  it('records a sales request with its key and relays its declared refusals', async () => {
    const f = fixture();
    f.payments.submitSalesRequest.mockResolvedValueOnce(RECEIPT);
    await expect(
      f.controller.submitSalesRequest({}, { plan: 'enterprise' }, withKeys('sales-1'), f.response),
    ).resolves.toEqual(RECEIPT);
    expect(f.payments.submitSalesRequest).toHaveBeenCalledWith({ plan: 'enterprise' }, 'sales-1');
    f.payments.submitSalesRequest.mockRejectedValueOnce(
      new ProblemException({ status: 409, code: 'billing.contact-email-required' }),
    );
    await expect(
      f.controller.submitSalesRequest({}, { plan: 'enterprise' }, withKeys('sales-2'), f.response),
    ).rejects.toMatchObject({ problem: { status: 409, code: 'billing.contact-email-required' } });
  });

  it('answers Retry-After when Billing does not serve the route yet', async () => {
    const f = fixture();
    f.payments.submitSalesRequest.mockRejectedValue(
      routeNotServed('billing-service', 'submitBillingSalesRequestInternal', 10, null),
    );
    await expect(
      f.controller.submitSalesRequest({}, { plan: 'enterprise' }, withKeys('k'), f.response),
    ).rejects.toMatchObject({ problem: { status: 503, code: 'upstream.unavailable' } });
    expect(f.setHeader).toHaveBeenCalledWith('Retry-After', '10');
  });
});
