---
name: cw-gateway-patterns
description: "How cadenway-api-gateway routes, aggregates and degrades: contract-first public routes, generated internal clients, parallel calls with timeouts, partial responses, error translation. Load it before any route or aggregate change."
---

# Gateway patterns

## An authenticated route

```text
request → auth guard (token) → scope guard → organization context → rate limit
        → controller → internal client(s) → mapping to openapi/public → response
```

## An aggregate

1. Start the calls that do not depend on each other together.
2. Give each a timeout (default 800 ms for secondary parts, the route budget for the main one).
3. If the main service fails, the route fails. If a secondary service fails, omit and flag
   that part when the public contract allows a partial response. Otherwise return the contract-defined error.
4. Map to the public contract; never forward internal shapes.

## Deadlines and internal calls

- A public route has a budget of 10 seconds. It travels as a deadline: each internal call gets the
  time left, never its own fresh timeout.
- One internal call waits 2 seconds at most, or the time left when that is shorter. The cap also
  bounds the main call of an aggregate.
- One retry, only on a connection error or a `503`, and only for an idempotent call.
- One circuit breaker per service: while it is open, the call fails at once, as a failing main or
  secondary service does in an aggregate.
- Deadline, retry and breaker belong to the internal HTTP client of `@cadenway/nest-common`; a route
  does not re-implement them.

## Errors

Internal `404` of another organization's resource becomes a public `404`, never `403`: the existence of
another tenant's data is not revealed.

Every error leaves as `application/problem+json` (RFC 9457): `type`, `title`, `status`, `detail`,
`instance`, plus `code` and, when the contract defines them, `details`.

- `code` is `<domain>.<reason>` in kebab-case and stable; its `title` is the English text of the
  public contract, and the webapp shows its own copy chosen by the `code`.
- The response carries `X-Request-Id`, the reference the webapp displays.
- The error filter comes from `@cadenway/nest-common`; an internal problem document is translated to
  the public contract, never forwarded.

## API usage metering

- `RateLimitGuard` meters each personal API token request it admits (`src/modules/api-usage/`);
  sessions and requests refused by authentication or by the rate limit are not metered.
- Windows per organization and token, one minute at most and never across a UTC month, are
  published as `api-usage.recorded.v1` through `EventPublisher.publishEnvelope` of the main entry
  point of `@cadenway/nest-messaging`, without an outbox: this gateway has no database. The record
  `id` is the `Nats-Msg-Id` and is reused on every retry. Every closed window is published (16 at a time); windows whose publication failed are capped at 60, and all unacknowledged windows at 5000. The broker connection opens in the background: the HTTP server never waits for NATS.
- `API_USAGE_METERING_ENABLED` (default `false`) is the only reason the gateway connects to NATS.

## Monthly API call allowance

- Behind `API_CALLS_QUOTA_ENFORCED` (default `false`), `RateLimitGuard` checks each personal API
  token request the per-minute limit admitted against `getBillingQuotaStatusInternal`, called as
  the actor `system` (`api-gateway`) with the token's organization. Billing decides `exceeded`.
  It requires `API_USAGE_METERING_ENABLED=true` (Billing counts only metered calls); the config
  refuses enforcement without metering at start-up.
- While it is `true`: `429 quota.api-calls-exceeded`, `Retry-After` = whole seconds until
  `period.end` computed at the refusal, and the request is not metered. Sessions are never checked.
- The status is kept per organization for 60 seconds (the contract's `max-age`), never past
  `period.end`, with one Billing call per organization in flight. Any Billing failure admits and
  meters the request (fail open), is kept 10 seconds and is logged once per outage.

## Decided, not built yet

- `POST /v1/realtime/tickets` issues the single-use ticket of the realtime handshake;
  cadenway-identity-service stores it hashed and the realtime gateway redeems it there. The route
  starts in cadenway-api-contracts.
- `Idempotency-Key` is forwarded unchanged: the owning service stores the key and replays the
  response.
