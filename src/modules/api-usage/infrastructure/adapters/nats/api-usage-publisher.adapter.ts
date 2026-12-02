import { API_USAGE_RECORDED_V1, eventSchemas } from '@cadenway/contracts/events/api-gateway';
import {
  DEFAULT_EVENT_SUBJECT_PREFIX,
  DEFAULT_EVENTS_STREAM,
  eventSubject,
  validateEvent,
  type EventPublisher,
} from '@cadenway/nest-messaging';

import type { ApiUsageRecord } from '../../../application/models/api-usage/api-usage-record.model.js';
import type { ApiUsagePublisher } from '../../../application/ports/outbound/messaging/api-usage/api-usage-publisher.port.js';

/** The system actor of every record: the gateway itself, never the user of the token. */
const GATEWAY_ACTOR = { type: 'system', id: 'api-gateway' } as const;

/**
 * Function createApiUsagePublisherAdapter
 *
 * @description
 * Publishes a closed window as `api-usage.recorded.v1` through the `EventPublisher` of
 * `@cadenway/nest-messaging`, directly and without an outbox: the gateway has no database. The
 * payload is validated against the contract, then sent once on `evt.api-usage.recorded.v1` to the
 * `EVENTS` stream with `Nats-Msg-Id` set to the record `id` (`publishEnvelope` keeps the id it is
 * given, where `publish` would draw a new one). Retrying is the meter's decision.
 *
 * @param {Pick<EventPublisher, 'publishEnvelope'>} events - The publisher of the kit.
 * @returns {ApiUsagePublisher} The adapter.
 */
export function createApiUsagePublisherAdapter(
  events: Pick<EventPublisher, 'publishEnvelope'>,
): ApiUsagePublisher {
  return {
    async publish(record: ApiUsageRecord): Promise<void> {
      const payload = validateEvent(eventSchemas, API_USAGE_RECORDED_V1, {
        id: record.id,
        occurredAt: record.occurredAt,
        organizationId: record.organizationId,
        actor: GATEWAY_ACTOR,
        version: 1,
        apiTokenId: record.apiTokenId,
        windowStart: record.windowStart,
        windowEnd: record.windowEnd,
        calls: record.calls,
      });
      await events.publishEnvelope({
        name: API_USAGE_RECORDED_V1,
        subject: eventSubject(DEFAULT_EVENT_SUBJECT_PREFIX, API_USAGE_RECORDED_V1),
        stream: DEFAULT_EVENTS_STREAM,
        payload,
        traceparent: null,
      });
    },
  };
}
