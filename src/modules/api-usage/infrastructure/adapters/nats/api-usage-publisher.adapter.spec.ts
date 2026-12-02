import { EventValidationError, type OutgoingEvent } from '@cadenway/nest-messaging';
import { describe, expect, it, vi } from 'vitest';

import type { ApiUsageRecord } from '../../../application/models/api-usage/api-usage-record.model.js';
import { createApiUsagePublisherAdapter } from './api-usage-publisher.adapter.js';

const RECORD: ApiUsageRecord = {
  id: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d70',
  occurredAt: '2026-12-02T09:15:00.120Z',
  organizationId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f',
  apiTokenId: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d71',
  windowStart: '2026-12-02T09:14:00.000Z',
  windowEnd: '2026-12-02T09:15:00.000Z',
  calls: 42,
};

describe('api usage publisher adapter', () => {
  it('publishes the record on evt.api-usage.recorded.v1 of EVENTS with its id as message id', async () => {
    const publishEnvelope = vi.fn((event: OutgoingEvent) =>
      Promise.resolve({
        id: event.payload.id,
        stream: 'EVENTS',
        streamSequence: 1,
        duplicate: false,
      }),
    );
    const adapter = createApiUsagePublisherAdapter({ publishEnvelope });

    await adapter.publish(RECORD);
    await adapter.publish(RECORD);

    expect(publishEnvelope).toHaveBeenCalledTimes(2);
    expect(publishEnvelope.mock.calls[0]?.[0]).toEqual({
      name: 'api-usage.recorded.v1',
      subject: 'evt.api-usage.recorded.v1',
      stream: 'EVENTS',
      payload: {
        ...RECORD,
        actor: { type: 'system', id: 'api-gateway' },
        version: 1,
      },
      traceparent: null,
    });
    expect(publishEnvelope.mock.calls[1]?.[0].payload.id).toBe(RECORD.id);
  });

  it('refuses a record outside the contract before sending anything', async () => {
    const publishEnvelope = vi.fn();
    const adapter = createApiUsagePublisherAdapter({ publishEnvelope });

    await expect(adapter.publish({ ...RECORD, calls: 0 })).rejects.toBeInstanceOf(
      EventValidationError,
    );
    expect(publishEnvelope).not.toHaveBeenCalled();
  });

  it('lets a failed acknowledgement reach the meter, which keeps the record', async () => {
    const adapter = createApiUsagePublisherAdapter({
      publishEnvelope: () => Promise.reject(new Error('TIMEOUT')),
    });

    await expect(adapter.publish(RECORD)).rejects.toThrow('TIMEOUT');
  });
});
