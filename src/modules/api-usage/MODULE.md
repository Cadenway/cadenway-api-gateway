# API usage

## Purpose

Meters the calls of personal API tokens for the monthly API allowance of their organization
(`apiCalls` of `getBillingUsage`) and publishes them to Billing as `api-usage.recorded.v1`
(`asyncapi/api-gateway.yaml` of `@cadenway/contracts`). Off by default: it runs only while
`API_USAGE_METERING_ENABLED` is `true`.

## Public entry points

| Entry point                      | Consumers  |
| -------------------------------- | ---------- |
| api-usage.module                 | rate-limit |
| public/api-usage/record-api-call | rate-limit |

`RecordApiCall` counts one call in memory. It is synchronous, never waits for the broker and never
fails the request; with metering off it counts nothing.

## What is counted

`RateLimitGuard` of `rate-limit` calls it for a request authenticated by a personal API token once
the per-minute rate limit admitted it, whatever the route answers next (validation errors and
upstream failures included). Sessions are never counted, nor requests the credential guard refuses
(`401`, `403`) or the rate limit refuses (`429`). The organization and the token come from the
introspection, never from the request; the secret never reaches the meter.

## Windows and publication

- One window per organization and token on each instance, opened by the first call. It closes one
  minute later at the latest, and at the first instant of the next UTC calendar month: a window
  never spans two months. A call at or after the end of a window closes it and opens the next one.
- A pass every second closes the windows that ended. A closed window gets a UUID `id` drawn once
  and is published at once, through `EventPublisher.publishEnvelope` of `@cadenway/nest-messaging`,
  directly, without an outbox (the gateway has no database), on `evt.api-usage.recorded.v1` of the
  `EVENTS` stream, with `Nats-Msg-Id` equal to `id` and the `api-gateway` system actor. The
  payload is validated against the contract first. One pass runs at a time, publishing every
  closed window oldest first, at most 16 at once, so many windows closing together (a month
  boundary, a busy instance, a shutdown) are all published while the broker answers.
- A window whose publication failed is kept and retried by each pass with the same `id`, never two
  attempts at once, until JetStream acknowledges it. Billing deduplicates by `id`, and JetStream
  within its deduplication window. A broker that is not connected yet is a failed publication.
- Only failed windows are capped: at most 60 per instance, the pending windows of the contract
  (windows still awaiting a successful publication after an attempt). Beyond, the oldest failed
  window is dropped and a `warn` line gives its call count. A publication failure is logged once
  per outage and its end once. Log lines carry counts only: no organization, token, user or
  address.
- On a stop, once Nest closed the HTTP listener, every open window is closed at the current instant
  and every closed window is published for at most 3 seconds (at once when the connection never
  opened), then the connection drains. What is still unacknowledged is logged as abandoned and
  lost. A crash loses every unacknowledged window. The count Billing receives is therefore a lower
  bound, as the contract states.

## Broker connection

While metering is on, `apiUsageEventPublisherProvider` builds a `BackgroundEventPublisher`: once the
gateway started (`onApplicationBootstrap` of the scheduler), it opens `MessagingModule.forRoot` of
`@cadenway/nest-messaging` in an application context of its own (`NestFactory.createApplicationContext`),
without awaiting it, with `NATS_URL`, `NATS_USER` (`api-gateway` in cadenway-ops) and
`NATS_PASSWORD`. The kit waits there for the first connection (reconnecting forever) and checks that
`EVENTS` exists; if it refuses (credentials, missing stream), the opening is tried again after 10
seconds. The HTTP server never waits for NATS and readiness never depends on it: until the
connection is open, every publication fails at once and the cap above applies. `nest-messaging`
0.7.1 has no non-blocking option of its own, and its connection factory is not public, hence the
separate context; its `close` runs the drain of the kit.

Metering off, the publisher, the meter and the scheduler are `null`, and nothing touches NATS.

The gateway exposes no metric of its own: the drops and outages are the log lines above.
