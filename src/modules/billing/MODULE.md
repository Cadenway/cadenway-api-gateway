# Billing

## Purpose

Exposes the selected organization's subscription, measured quota usage, plan catalog, seats,
scheduled plan changes, hosted Checkout, Stripe Billing Portal, sales requests and invoices.
Relays Stripe billing deliveries to Billing using their original bytes and signature.

## Public entry point

`GET /v1/billing/subscription` accepts a session and requires a selected organization.
The gateway reads the actor's current membership from Organization and calls Billing only for
an active owner. The signed request context is passed to both generated clients.

`GET /v1/billing/plans` (`listBillingPlans`) accepts any session, with or without a selected
organization, and checks no membership: the catalog holds no organization data. Billing is called
with the user of the session (and its organization, which Billing ignores). A success answers
`Cache-Control: private, max-age=300`; every error stays `private, no-store`.

Every other route checks the active owner with Organization first, on every request, retries of
a write included, and honors `If-Organization-Match`:

- `GET /v1/billing/subscription/details` answers the details with the `ETag` of the subscription
  record (`"<version>"`, checked against the body version).
- `PUT /v1/billing/subscription/seats`, `DELETE /v1/billing/subscription/scheduled-seat-change`,
  `PUT` and `DELETE /v1/billing/subscription/scheduled-plan-change` require `If-Match`
  (`"<version>"`) and `Idempotency-Key`, both validated before any call and relayed unchanged.
  They answer the new `ETag` (with the body, or `204` for a cancellation). Billing compares the
  version, serializes the changes and owns the replay.
- `POST /v1/billing/checkout` (with the optional `interval`) and `POST /v1/billing/sales-requests`
  require `Idempotency-Key`. `POST /v1/billing/portal` takes none: each call creates a new
  Stripe Billing Portal session.
- `GET /v1/billing/invoices` relays the opaque cursor.
- `GET /v1/billing/usage` (`getBillingUsage`) relays the monthly API call and automation run
  counters of `getBillingUsageInternal`. Billing declares no client error the route relays: a
  Billing failure answers `503` (a declared code without details, otherwise `upstream.failed`).

Unsafe methods pass the session CSRF check (allowed `Origin`, JSON body) of the credential guard;
the bodiless `DELETE`s need no media type.

## Retries and failures

Reads keep the one retry of the internal HTTP client. Every write that can move money or create a
Stripe session (seats, scheduled changes, Checkout, portal, sales request) is sent with
`idempotent: false` and never retried by the gateway: a replay with the same key is the client's
decision, and Billing answers it.

The public route relays only the client errors its operation declares, with their details
(`details.version` of `412 request.version-mismatch`, titled "The subscription changed in the meantime.",
`details.seatsInUse` of `409 billing.seats-below-usage`, the usage of
`409 billing.usage-exceeds-plan`), plus `409 billing.subscription-change-in-progress`,
`billing.seats-not-adjustable`, `billing.plan-change-unavailable`, `billing.customer-missing`,
`billing.contact-email-required`, `billing.price-unavailable`, `idempotency.request-in-progress`
and `422 idempotency.key-reused`. Dependency failures keep a declared `503` code without upstream
details; anything else is `503 upstream.failed`.

A Billing release that does not serve one of the routes added by `@cadenway/contracts` 0.52 or
0.53 (`getBillingUsageInternal`) yet
answers `404`: the route answers `503 upstream.unavailable` (`details.service: billing-service`)
with `Retry-After: 10`, and nothing ran.

`POST /v1/billing/webhooks/stripe` is public, uses a separate provider and address
rate limit, and sends one delivery to Billing under a signed system identity. Billing
verifies the signature and commits or rejects the delivery. The gateway does not decode it.

Every other response carries `Cache-Control: private, no-store`. The public validators project
every body, so a member Billing adds later never reaches the applications before the public
contract declares it.
