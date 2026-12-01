import { ProblemException, runWithOrganizationContext } from '@cadenway/nest-common';
import type { OrganizationContext } from '@cadenway/nest-common';
import { describe, expect, it, vi } from 'vitest';

import { ATELIER_NORD_ID, CAMILLE } from '../../../../../../tests/support/fake-identity.js';
import type { OrganizationServiceClient } from '../../../../../clients/organization-service.client.js';
import { routeNotServed } from '../../../../../problems/upstream-answer.js';
import { createPaymentsAdapter } from './payments.adapter.js';

const context: OrganizationContext = {
  organizationId: ATELIER_NORD_ID,
  actor: { type: 'user', id: CAMILLE.id },
  role: 'owner',
  scopes: [],
};

function fixture(role: 'owner' | 'member' = 'owner', id = ATELIER_NORD_ID) {
  const getOrganization = vi.fn<OrganizationServiceClient['getOrganization']>().mockResolvedValue({
    id,
    name: 'Atelier Nord',
    slug: 'atelier-nord',
    description: null,
    website: null,
    defaultLanguage: 'fr',
    plan: 'free',
    memberCount: 1,
    role,
    createdAt: '2026-01-01T00:00:00Z',
    version: 1,
  });
  const startCheckout = vi.fn().mockResolvedValue({ url: 'https://checkout.example.test/session' });
  const listInvoices = vi.fn().mockResolvedValue({ items: [], nextCursor: null });
  const openPortal = vi.fn().mockResolvedValue({ url: 'https://billing.stripe.com/p/session/x' });
  const submitSalesRequest = vi.fn().mockResolvedValue({
    id: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d60',
    submittedAt: '2026-11-24T10:15:00Z',
  });
  return {
    getOrganization,
    startCheckout,
    listInvoices,
    openPortal,
    submitSalesRequest,
    adapter: createPaymentsAdapter(
      { getOrganization },
      { startCheckout, listInvoices, openPortal, submitSalesRequest },
    ),
  };
}

describe('payment authority adapter', () => {
  it('rechecks current ownership for every checkout replay and invoice page', async () => {
    const f = fixture();
    await runWithOrganizationContext(context, async () => {
      await f.adapter.startCheckout({ plan: 'team' }, 'request-key');
      await f.adapter.startCheckout({ plan: 'team' }, 'request-key');
      await f.adapter.listInvoices({ limit: 50, cursor: 'next' });
    });
    expect(f.getOrganization).toHaveBeenCalledTimes(3);
    expect(f.startCheckout).toHaveBeenCalledTimes(2);
    expect(f.startCheckout).toHaveBeenCalledWith({ plan: 'team' }, 'request-key');
    expect(f.listInvoices).toHaveBeenCalledWith({ limit: 50, cursor: 'next' });
  });

  it.each(['member', 'wrong-tenant'] as const)(
    'refuses %s before reaching Billing',
    async (kind) => {
      const f =
        kind === 'member'
          ? fixture('member')
          : fixture('owner', '01938f6e-0000-7000-8000-000000000002');
      await expect(
        runWithOrganizationContext(context, () => f.adapter.startCheckout({ plan: 'team' }, 'key')),
      ).rejects.toMatchObject({ problem: { status: kind === 'member' ? 403 : 503 } });
      expect(f.startCheckout).not.toHaveBeenCalled();
    },
  );

  it('rechecks ownership before each portal session and sales request', async () => {
    const f = fixture();
    await runWithOrganizationContext(context, async () => {
      await f.adapter.openPortal({ flow: 'payment-method-update' });
      await f.adapter.submitSalesRequest({ plan: 'enterprise' }, 'sales-key');
      await f.adapter.submitSalesRequest({ plan: 'enterprise' }, 'sales-key');
    });
    expect(f.getOrganization).toHaveBeenCalledTimes(3);
    expect(f.openPortal).toHaveBeenCalledWith({ flow: 'payment-method-update' });
    expect(f.submitSalesRequest).toHaveBeenNthCalledWith(2, { plan: 'enterprise' }, 'sales-key');
  });

  it('refuses a member before opening a portal session', async () => {
    const f = fixture('member');
    await expect(
      runWithOrganizationContext(context, () => f.adapter.openPortal({})),
    ).rejects.toMatchObject({ problem: { status: 403, code: 'organization.role-forbidden' } });
    expect(f.openPortal).not.toHaveBeenCalled();
  });

  it.each([
    [409, 'billing.price-unavailable'],
    [409, 'billing.customer-missing'],
    [409, 'billing.contact-email-required'],
    [422, 'idempotency.key-reused'],
  ] as const)('relays the declared Billing problem %s %s', async (status, code) => {
    const f = fixture();
    f.startCheckout.mockRejectedValue(new ProblemException({ status, code }));
    await expect(
      runWithOrganizationContext(context, () =>
        f.adapter.startCheckout({ plan: 'team', interval: 'year' }, 'key'),
      ),
    ).rejects.toMatchObject({ problem: { status, code } });
  });

  it('keeps the retry delay of a Billing route not served yet', async () => {
    const f = fixture();
    const notServed = routeNotServed('billing-service', 'openBillingPortalInternal', 10, null);
    f.openPortal.mockRejectedValue(notServed);
    await expect(runWithOrganizationContext(context, () => f.adapter.openPortal({}))).rejects.toBe(
      notServed,
    );
  });

  it('translates Billing conflicts without disclosing upstream details', async () => {
    const f = fixture();
    f.startCheckout.mockRejectedValue(
      new ProblemException({
        status: 409,
        code: 'billing.checkout-in-progress',
        detail: 'provider-private',
      }),
    );
    await expect(
      runWithOrganizationContext(context, () => f.adapter.startCheckout({ plan: 'team' }, 'key')),
    ).rejects.toMatchObject({ problem: { status: 409, code: 'billing.checkout-in-progress' } });
    try {
      await runWithOrganizationContext(context, () =>
        f.adapter.startCheckout({ plan: 'team' }, 'key'),
      );
    } catch (error) {
      expect(JSON.stringify(error)).not.toContain('provider-private');
    }
  });
});
