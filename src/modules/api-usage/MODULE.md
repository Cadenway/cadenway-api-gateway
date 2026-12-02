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
- A pass every second closes the windows that ended. A closed window becomes pending with a UUID
  `id` drawn once, then is published through `EventPublisher.publishEnvelope` of
  `@cadenway/nest-messaging`, directly, without an outbox (the gateway has no database), on
  `evt.api-usage.recorded.v1` of the `EVENTS` stream, with `Nats-Msg-Id` equal to `id` and the
  `api-gateway` system actor. The payload is validated against the contract first.
- A window stays pending until JetStream acknowledges it; each pass retries it with the same `id`,
  never two attempts at once. Billing deduplicates by `id`, and JetStream within its deduplication
  window.
- At most 60 windows stay pending per instance. Beyond, the oldest is dropped and a `warn` line
  gives its call count. A publication failure is logged once per outage and its end once. Log lines
  carry counts only: no organization, token, user or address.
- On a stop, once Nest closed the HTTP listener, every open window is closed at the current instant
  and the pending windows are published for at most 3 seconds, before the global `MessagingModule`
  drains its connection. What is still pending is logged as abandoned and lost. A crash loses every
  pending window. The count Billing receives is therefore a lower bound, as the contract states.

## Broker connection

`appModule` of `src/app.module.ts` adds `MessagingModule.forRoot` only while metering is on, with
`NATS_URL`, `NATS_USER` (`api-gateway` in cadenway-ops) and `NATS_PASSWORD`. The gateway then waits
for NATS and checks that `EVENTS` exists before it listens, like every backend of the kit; its
readiness does not follow NATS afterwards, because a broker outage only keeps windows pending.
Metering off, the meter and its scheduler are `null`, nothing imports a broker connection and the
gateway starts without NATS. Metering on without `MessagingModule` stops the start-up.

The gateway exposes no metric of its own: the drops and outages are the log lines above.
