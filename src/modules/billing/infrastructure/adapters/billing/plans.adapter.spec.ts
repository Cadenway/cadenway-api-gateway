import { ProblemException } from '@cadenway/nest-common';
import { describe, expect, it, vi } from 'vitest';

import { createPlansAdapter } from './plans.adapter.js';

describe('plans adapter', () => {
  it('reads the catalog without any membership check', async () => {
    const listPlans = vi.fn().mockResolvedValue({ plans: [] });
    await expect(createPlansAdapter({ listPlans }).list()).resolves.toEqual({ plans: [] });
    expect(listPlans).toHaveBeenCalledOnce();
  });

  it('sanitizes a Billing failure to its declared code', async () => {
    const listPlans = vi.fn().mockRejectedValue(
      new ProblemException({
        status: 503,
        code: 'billing.unavailable',
        details: { service: 'billing-service', stripe: 'private' },
      }),
    );
    const failure = await createPlansAdapter({ listPlans })
      .list()
      .catch((error: unknown) => error);
    expect(failure).toMatchObject({ problem: { status: 503, code: 'billing.unavailable' } });
    expect(JSON.stringify(failure)).not.toContain('private');
  });
});
