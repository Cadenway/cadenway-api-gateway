import { ProblemException, runWithOrganizationContext } from '@cadenway/nest-common';
import type { OrganizationContext } from '@cadenway/nest-common';
import { describe, expect, it, vi } from 'vitest';

import { ATELIER_NORD_ID, CAMILLE } from '../../../../../../tests/support/fake-identity.js';
import type { BillingServiceClient } from '../../../../../clients/billing-service.client.js';
import type { OrganizationServiceClient } from '../../../../../clients/organization-service.client.js';
import { routeNotServed } from '../../../../../problems/upstream-answer.js';
import { createUsageAdapter } from './usage.adapter.js';

const context: OrganizationContext = {
  organizationId: ATELIER_NORD_ID,
  actor: { type: 'user', id: CAMILLE.id },
  role: 'owner',
  scopes: [],
};

function fixture(role: 'owner' | 'member' = 'owner') {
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
  const getUsage = vi.fn<BillingServiceClient['getUsage']>();
  return {
    getOrganization,
    getUsage,
    adapter: createUsageAdapter({ getOrganization }, { getUsage }),
  };
}

describe('usage adapter', () => {
  it('checks the current owner on every read before calling Billing', async () => {
    const f = fixture();
    const usage = { period: { start: '2026-12-01T00:00:00Z', end: '2027-01-01T00:00:00Z' } };
    f.getUsage.mockResolvedValue(usage as Awaited<ReturnType<BillingServiceClient['getUsage']>>);
    await runWithOrganizationContext(context, async () => {
      await expect(f.adapter.read()).resolves.toBe(usage);
      await f.adapter.read();
    });
    expect(f.getOrganization).toHaveBeenCalledTimes(2);
    expect(f.getUsage).toHaveBeenCalledTimes(2);
  });

  it('refuses a member before reaching Billing', async () => {
    const f = fixture('member');
    await expect(runWithOrganizationContext(context, () => f.adapter.read())).rejects.toMatchObject(
      {
        problem: { status: 403, code: 'organization.role-forbidden' },
      },
    );
    expect(f.getUsage).not.toHaveBeenCalled();
  });

  it('keeps a declared unavailable code without details and the retry delay of an unserved route', async () => {
    const f = fixture();
    f.getUsage.mockRejectedValueOnce(
      new ProblemException({
        status: 503,
        code: 'billing.unavailable',
        details: { service: 'billing-service', reason: 'counters' },
      }),
    );
    const failure = await runWithOrganizationContext(context, () => f.adapter.read()).catch(
      (error: unknown) => error,
    );
    expect(failure).toMatchObject({ problem: { status: 503, code: 'billing.unavailable' } });
    expect((failure as ProblemException).problem).not.toHaveProperty('details');
    const unserved = routeNotServed(
      'billing-service',
      'getBillingUsageInternal',
      10,
      new ProblemException({ status: 404, code: 'http.not-found' }),
    );
    f.getUsage.mockRejectedValueOnce(unserved);
    await expect(runWithOrganizationContext(context, () => f.adapter.read())).rejects.toBe(
      unserved,
    );
  });

  it('turns an undeclared Billing client error into a sanitized 503', async () => {
    const f = fixture();
    f.getUsage.mockRejectedValue(new ProblemException({ status: 400, code: 'request.invalid' }));
    await expect(runWithOrganizationContext(context, () => f.adapter.read())).rejects.toMatchObject(
      { problem: { status: 503, code: 'upstream.failed' } },
    );
  });
});
