import { ProblemException, runWithOrganizationContext } from '@cadenway/nest-common';
import type { OrganizationContext } from '@cadenway/nest-common';
import { describe, expect, it, vi } from 'vitest';

import { ATELIER_NORD_ID, CAMILLE } from '../../../../../../tests/support/fake-identity.js';
import type { OrganizationServiceClient } from '../../../../../clients/organization-service.client.js';
import { routeNotServed } from '../../../../../problems/upstream-answer.js';
import {
  createSubscriptionChangesAdapter,
  type BillingSubscriptionChangesClient,
} from './subscription-changes.adapter.js';

const context: OrganizationContext = {
  organizationId: ATELIER_NORD_ID,
  actor: { type: 'user', id: CAMILLE.id },
  role: 'owner',
  scopes: [],
};
const WRITE = { ifMatch: '"7"', idempotencyKey: 'seat-key' };

function fixture(role: 'owner' | 'admin' = 'owner') {
  const getOrganization = vi.fn<OrganizationServiceClient['getOrganization']>().mockResolvedValue({
    id: ATELIER_NORD_ID,
    name: 'Atelier Nord',
    slug: 'atelier-nord',
    description: null,
    website: null,
    defaultLanguage: 'fr',
    plan: 'team',
    memberCount: 18,
    role,
    createdAt: '2026-01-01T00:00:00Z',
    version: 1,
  });
  const billing = {
    getSubscriptionDetails: vi.fn<BillingSubscriptionChangesClient['getSubscriptionDetails']>(),
    updateSeats: vi.fn<BillingSubscriptionChangesClient['updateSeats']>(),
    cancelSeatChange: vi.fn<BillingSubscriptionChangesClient['cancelSeatChange']>(),
    schedulePlanChange: vi.fn<BillingSubscriptionChangesClient['schedulePlanChange']>(),
    cancelPlanChange: vi.fn<BillingSubscriptionChangesClient['cancelPlanChange']>(),
  };
  return {
    getOrganization,
    billing,
    adapter: createSubscriptionChangesAdapter({ getOrganization }, billing),
  };
}

describe('subscription changes adapter', () => {
  it('rechecks the current owner before every change, a retried one included', async () => {
    const f = fixture();
    f.billing.updateSeats.mockResolvedValue({ body: {}, etag: '"8"' });
    f.billing.cancelPlanChange.mockResolvedValue({ etag: '"9"' });
    await runWithOrganizationContext(context, async () => {
      await f.adapter.updateSeats({ quantity: 27 }, WRITE);
      await f.adapter.updateSeats({ quantity: 27 }, WRITE);
      await f.adapter.cancelPlanChange(WRITE);
    });
    expect(f.getOrganization).toHaveBeenCalledTimes(3);
    expect(f.billing.updateSeats).toHaveBeenCalledWith({ quantity: 27 }, WRITE);
  });

  it('refuses an admin before reaching Billing', async () => {
    const f = fixture('admin');
    await expect(
      runWithOrganizationContext(context, () =>
        f.adapter.schedulePlanChange({ plan: 'free' }, WRITE),
      ),
    ).rejects.toMatchObject({ problem: { status: 403, code: 'organization.role-forbidden' } });
    expect(f.billing.schedulePlanChange).not.toHaveBeenCalled();
  });

  it('keeps Billing client errors and their details for the route to filter', async () => {
    const f = fixture();
    const mismatch = new ProblemException({
      status: 412,
      code: 'request.version-mismatch',
      details: { version: 9 },
    });
    f.billing.cancelSeatChange.mockRejectedValue(mismatch);
    await expect(
      runWithOrganizationContext(context, () => f.adapter.cancelSeatChange(WRITE)),
    ).rejects.toBe(mismatch);
  });

  it.each([
    [
      new ProblemException({ status: 503, code: 'billing.unavailable', detail: 'stripe-private' }),
      'billing.unavailable',
    ],
    [
      new ProblemException({ status: 403, code: 'auth.issuer-not-allowed' }),
      'upstream.unauthorized',
    ],
    [new ProblemException({ status: 503, code: 'stripe.timeout' }), 'upstream.failed'],
  ])('sanitizes a dependency failure', async (error, code) => {
    const f = fixture();
    f.billing.getSubscriptionDetails.mockRejectedValue(error);
    const failure = await runWithOrganizationContext(context, () => f.adapter.readDetails()).catch(
      (thrown: unknown) => thrown,
    );
    expect(failure).toMatchObject({ problem: { status: 503, code } });
    expect(JSON.stringify(failure)).not.toContain('stripe-private');
  });

  it('keeps the retry delay of a Billing route not served yet', async () => {
    const f = fixture();
    const notServed = routeNotServed('billing-service', 'updateBillingSeatsInternal', 10, null);
    f.billing.updateSeats.mockRejectedValue(notServed);
    await expect(
      runWithOrganizationContext(context, () => f.adapter.updateSeats({ quantity: 2 }, WRITE)),
    ).rejects.toBe(notServed);
  });
});
