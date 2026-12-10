import { ProblemException } from '@cadenway/nest-common';
import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';

import { routeNotServed } from '../../../../../../problems/upstream-answer.js';
import type { SubscriptionChangesPort } from '../../../../application/ports/outbound/billing/subscription-changes/subscription-changes.port.js';
import { CancelPlanChange } from '../../../../application/use-cases/commands/billing/cancel-plan-change/cancel-plan-change.use-case.js';
import { CancelSeatChange } from '../../../../application/use-cases/commands/billing/cancel-seat-change/cancel-seat-change.use-case.js';
import { SchedulePlanChange } from '../../../../application/use-cases/commands/billing/schedule-plan-change/schedule-plan-change.use-case.js';
import { UpdateSeats } from '../../../../application/use-cases/commands/billing/update-seats/update-seats.use-case.js';
import { GetSubscriptionDetails } from '../../../../application/use-cases/queries/billing/get-subscription-details/get-subscription-details.use-case.js';
import { SubscriptionChangesController } from './subscription-changes.controller.js';

const SEAT_CHANGE = {
  version: 8,
  seats: { used: 18, limit: 27, quantity: 27 },
  scheduledSeatChange: null,
};

function fixture() {
  const port = {
    readDetails: vi.fn<SubscriptionChangesPort['readDetails']>(),
    updateSeats: vi.fn<SubscriptionChangesPort['updateSeats']>(),
    cancelSeatChange: vi.fn<SubscriptionChangesPort['cancelSeatChange']>(),
    schedulePlanChange: vi.fn<SubscriptionChangesPort['schedulePlanChange']>(),
    cancelPlanChange: vi.fn<SubscriptionChangesPort['cancelPlanChange']>(),
  };
  const controller = new SubscriptionChangesController(
    new GetSubscriptionDetails(port),
    new UpdateSeats(port),
    new CancelSeatChange(port),
    new SchedulePlanChange(port),
    new CancelPlanChange(port),
  );
  const setHeader = vi.fn();
  return { port, controller, setHeader, response: { setHeader } as unknown as Response };
}

function headers(values: Readonly<Record<string, string[]>>): Request {
  return { headersDistinct: values } as unknown as Request;
}

const WRITE = headers({ 'if-match': ['"7"'], 'idempotency-key': ['seats-1'] });

describe('subscription changes controller', () => {
  it('relays the seat change with its version and key and answers the new ETag', async () => {
    const f = fixture();
    f.port.updateSeats.mockResolvedValue({
      body: { ...SEAT_CHANGE, internal: 'hidden' },
      etag: '"8"',
    });
    await expect(
      f.controller.updateSeats({}, { quantity: 27 }, WRITE, f.response),
    ).resolves.toEqual(SEAT_CHANGE);
    expect(f.port.updateSeats).toHaveBeenCalledWith(
      { quantity: 27 },
      { ifMatch: '"7"', idempotencyKey: 'seats-1' },
    );
    expect(f.setHeader).toHaveBeenCalledWith('ETag', '"8"');
    expect(f.setHeader).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
  });

  it.each([
    ['a missing If-Match', headers({ 'idempotency-key': ['k'] })],
    ['a weak If-Match', headers({ 'if-match': ['W/"7"'], 'idempotency-key': ['k'] })],
    ['a repeated key', headers({ 'if-match': ['"7"'], 'idempotency-key': ['a', 'b'] })],
    ['a missing key', headers({ 'if-match': ['"7"'] })],
  ])('refuses %s before any call', async (_case, request) => {
    const f = fixture();
    await expect(
      f.controller.updateSeats({}, { quantity: 27 }, request, f.response),
    ).rejects.toMatchObject({ problem: { status: 400, code: 'request.invalid' } });
    await expect(f.controller.cancelPlanChange({}, request, f.response)).rejects.toMatchObject({
      problem: { status: 400, code: 'request.invalid' },
    });
    expect(f.port.updateSeats).not.toHaveBeenCalled();
    expect(f.port.cancelPlanChange).not.toHaveBeenCalled();
  });

  it('relays the declared refusals with their public details', async () => {
    const f = fixture();
    f.port.updateSeats.mockRejectedValueOnce(
      new ProblemException({
        status: 409,
        code: 'billing.seats-below-usage',
        details: { seatsInUse: 18, service: 'billing-service' },
      }),
    );
    await expect(
      f.controller.updateSeats({}, { quantity: 16 }, WRITE, f.response),
    ).rejects.toMatchObject({
      problem: { status: 409, code: 'billing.seats-below-usage', details: { seatsInUse: 18 } },
    });
    f.port.updateSeats.mockRejectedValueOnce(
      new ProblemException({
        status: 412,
        code: 'request.version-mismatch',
        details: { version: 9 },
      }),
    );
    await expect(
      f.controller.updateSeats({}, { quantity: 16 }, WRITE, f.response),
    ).rejects.toMatchObject({
      problem: {
        status: 412,
        code: 'request.version-mismatch',
        title: 'The subscription changed in the meantime.',
        details: { version: 9 },
      },
    });
    f.port.schedulePlanChange.mockRejectedValueOnce(
      new ProblemException({ status: 409, code: 'billing.subscription-change-in-progress' }),
    );
    await expect(
      f.controller.schedulePlanChange({}, { plan: 'free' }, WRITE, f.response),
    ).rejects.toMatchObject({
      problem: { status: 409, code: 'billing.subscription-change-in-progress' },
    });
  });

  it('answers an undeclared conflict as an upstream failure', async () => {
    const f = fixture();
    f.port.cancelSeatChange.mockRejectedValue(
      new ProblemException({ status: 409, code: 'billing.seats-below-usage' }),
    );
    await expect(f.controller.cancelSeatChange({}, WRITE, f.response)).rejects.toMatchObject({
      problem: { status: 503, code: 'upstream.failed' },
    });
  });

  it('answers 204 cancellations with the record ETag', async () => {
    const f = fixture();
    f.port.cancelSeatChange.mockResolvedValue({ etag: '"9"' });
    f.port.cancelPlanChange.mockResolvedValue({ etag: '"10"' });
    await expect(f.controller.cancelSeatChange({}, WRITE, f.response)).resolves.toBeUndefined();
    await expect(f.controller.cancelPlanChange({}, WRITE, f.response)).resolves.toBeUndefined();
    expect(f.setHeader).toHaveBeenCalledWith('ETag', '"9"');
    expect(f.setHeader).toHaveBeenCalledWith('ETag', '"10"');
  });

  it('answers Retry-After for a route Billing does not serve yet', async () => {
    const f = fixture();
    f.port.readDetails.mockRejectedValue(
      routeNotServed('billing-service', 'getBillingSubscriptionDetailsInternal', 10, null),
    );
    await expect(f.controller.getDetails({}, f.response)).rejects.toMatchObject({
      problem: { status: 503, code: 'upstream.unavailable' },
    });
    expect(f.setHeader).toHaveBeenCalledWith('Retry-After', '10');
  });
});
