import type { OutgoingEvent } from '@cadenway/nest-messaging';
import type { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  BackgroundEventPublisher,
  MessagingNotConnectedError,
  type MessagingSession,
} from './background-event-publisher.adapter.js';

const EVENT = { payload: { id: 'record-id' } } as unknown as OutgoingEvent;

/** A logger that records nothing. */
function quietLogger(): Logger {
  return { log: vi.fn(), warn: vi.fn() } as unknown as Logger;
}

/** A session whose publisher acknowledges every event. */
function session(): MessagingSession & { readonly closeMock: ReturnType<typeof vi.fn> } {
  const closeMock = vi.fn(() => Promise.resolve());
  return {
    publisher: {
      publishEnvelope: (event: OutgoingEvent) =>
        Promise.resolve({
          id: event.payload.id,
          stream: 'EVENTS',
          streamSequence: 1,
          duplicate: false,
        }),
    },
    close: closeMock,
    closeMock,
  };
}

describe('BackgroundEventPublisher', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns at once and fails publications until the connection opens', async () => {
    let connect: (value: MessagingSession) => void = () => undefined;
    const open = vi.fn(
      () =>
        new Promise<MessagingSession>((resolve) => {
          connect = resolve;
        }),
    );
    const events = new BackgroundEventPublisher(open, 10_000, quietLogger());

    events.start();
    expect(events.connected).toBe(false);
    await expect(events.publishEnvelope(EVENT)).rejects.toBeInstanceOf(MessagingNotConnectedError);

    const opened = session();
    connect(opened);
    await vi.advanceTimersByTimeAsync(0);
    expect(events.connected).toBe(true);
    await expect(events.publishEnvelope(EVENT)).resolves.toMatchObject({ id: 'record-id' });

    await events.stop();
    expect(opened.closeMock).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledOnce();
  });

  it('opens again after a refused opening, and logs the failure without its details', async () => {
    const warn = vi.fn();
    const logger = { log: vi.fn(), warn } as unknown as Logger;
    const open = vi
      .fn<() => Promise<MessagingSession>>()
      .mockRejectedValueOnce(Object.assign(new Error('stream EVENTS not found'), { name: 'X' }))
      .mockResolvedValueOnce(session());
    const events = new BackgroundEventPublisher(open, 10_000, logger);

    events.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(events.connected).toBe(false);
    expect(warn).toHaveBeenCalledWith({ reason: 'X' }, 'api usage cannot open NATS; trying again');

    await vi.advanceTimersByTimeAsync(10_000);
    expect(open).toHaveBeenCalledTimes(2);
    expect(events.connected).toBe(true);
    await events.stop();
  });

  it('opens nothing more once stopped, and closes a session that opens late', async () => {
    let connect: (value: MessagingSession) => void = () => undefined;
    const open = vi.fn(
      () =>
        new Promise<MessagingSession>((resolve) => {
          connect = resolve;
        }),
    );
    const events = new BackgroundEventPublisher(open, 10_000, quietLogger());
    events.start();

    await events.stop();
    const late = session();
    connect(late);
    await vi.advanceTimersByTimeAsync(0);

    expect(events.connected).toBe(false);
    expect(late.closeMock).toHaveBeenCalledOnce();
    events.start();
    expect(open).toHaveBeenCalledOnce();
  });
});
