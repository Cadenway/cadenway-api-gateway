import { ProblemException } from '@cadenway/nest-common';
import type { Response } from 'express';
import { describe, expect, it, vi } from 'vitest';

import { ListPlans } from '../../../../application/use-cases/queries/billing/list-plans/list-plans.use-case.js';
import { PlansController } from './plans.controller.js';

const FREE = {
  plan: 'free',
  availability: 'included',
  limits: {
    seatLimit: 10,
    storageByteLimit: 5_000_000_000,
    apiCallsPerMonth: null,
    automationRunsPerMonth: null,
    auditLogRetentionDays: 90,
  },
  features: ['social-sign-in'],
  prices: [],
  defaultCheckoutInterval: null,
};

describe('plans controller', () => {
  it('returns the catalog with the browser-only five-minute cache', async () => {
    const list = vi.fn().mockResolvedValue({ plans: [{ ...FREE, priceId: 'price_private' }] });
    const setHeader = vi.fn();
    const controller = new PlansController(new ListPlans({ list }));
    await expect(controller.listPlans({}, { setHeader } as unknown as Response)).resolves.toEqual({
      plans: [FREE],
    });
    expect(setHeader).toHaveBeenCalledWith('Cache-Control', 'private, max-age=300');
  });

  it('keeps the private no-store policy of the error path', async () => {
    const list = vi
      .fn()
      .mockRejectedValue(new ProblemException({ status: 503, code: 'billing.unavailable' }));
    const setHeader = vi.fn();
    const controller = new PlansController(new ListPlans({ list }));
    await expect(
      controller.listPlans({}, { setHeader } as unknown as Response),
    ).rejects.toMatchObject({ problem: { status: 503, code: 'billing.unavailable' } });
    expect(setHeader).not.toHaveBeenCalledWith('Cache-Control', 'private, max-age=300');
  });
});
