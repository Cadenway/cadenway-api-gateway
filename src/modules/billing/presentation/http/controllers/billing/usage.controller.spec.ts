import { ProblemException } from '@cadenway/nest-common';
import type { Response } from 'express';
import { describe, expect, it, vi } from 'vitest';

import { GetUsage } from '../../../../application/use-cases/queries/billing/get-usage/get-usage.use-case.js';
import { UsageController } from './usage.controller.js';

const USAGE = {
  period: { start: '2026-12-01T00:00:00Z', end: '2027-01-01T00:00:00Z' },
  apiCalls: {
    used: 2140,
    allowance: { kind: 'limited', limit: 10000 },
    measuredSince: '2026-12-01T00:00:00Z',
  },
  automationRuns: {
    used: 37,
    allowance: { kind: 'unlimited' },
    measuredSince: '2026-12-01T00:00:00Z',
  },
};

describe('usage controller', () => {
  it('projects the published counters and marks them private', async () => {
    const read = vi.fn().mockResolvedValue({
      ...USAGE,
      apiCalls: { ...USAGE.apiCalls, internal: true },
      internal: true,
    });
    const setHeader = vi.fn();
    const controller = new UsageController(new GetUsage({ read }));

    await expect(controller.getUsage({}, { setHeader } as unknown as Response)).resolves.toEqual(
      USAGE,
    );
    expect(setHeader).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
  });

  it('relays the refusal of a former owner', async () => {
    const response = { setHeader: vi.fn() } as unknown as Response;
    const forbidden = new UsageController(
      new GetUsage({
        read: () =>
          Promise.reject(
            new ProblemException({ status: 403, code: 'organization.role-forbidden' }),
          ),
      }),
    );
    await expect(forbidden.getUsage({}, response)).rejects.toMatchObject({
      problem: { status: 403, code: 'organization.role-forbidden' },
    });
  });
});
