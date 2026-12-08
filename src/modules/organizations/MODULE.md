# Organizations

Owns the public routes of `openapi/public/organizations.yaml`: create an organization, list the
organizations of the caller (the picker), read and update the current organization and its
authentication policy, and choose the current organization of the session. organization-service
owns organizations and decides every role rule; identity-service keeps the current organization of
a session, checks the membership against its copy of the memberships, and keeps and applies the
authentication policy of each organization (decision D5). The gateway decides none of it.

## Public entry points

This module exposes its HTTP routes. It publishes no TypeScript entry points to other modules.

| Entry point | Consumers |
| ----------- | --------- |
| None        | None      |

## API

| Public route                                    | Internal call                                                                         |
| ----------------------------------------------- | ------------------------------------------------------------------------------------- |
| `POST /v1/organizations`                        | `POST /internal/v1/organizations` (organization-service)                              |
| `POST /v1/organizations` with `Idempotency-Key` | `POST /internal/v1/organization-creations` (organization-service)                     |
| `GET /v1/organizations`                         | `GET /internal/v1/organizations` (organization-service)                               |
| `GET /v1/organization`                          | `GET /internal/v1/organization` (organization-service)                                |
| `PATCH /v1/organization`                        | `PATCH /internal/v1/organization` (organization-service)                              |
| `PUT /v1/session/organization`                  | `PUT /internal/v1/sessions/{sessionId}/organization` (identity-service)               |
| `GET /v1/organization/authentication-policy`    | `GET /internal/v1/organization/authentication-policy` (identity-service)              |
| `PATCH /v1/organization/authentication-policy`  | `PATCH /internal/v1/organization/authentication-policy?sessionId=` (identity-service) |

## Decisions

- Session only: a personal API token gets `403 auth.api-token-not-accepted`. The routes on the
  current organization answer `403 organization.not-selected` before any call when the session
  has none.
- The organization of a call is the one of the internal token, from the introspection; the body
  never names it, except for the choice of the current organization, which identity-service checks.
- Reads and writes of the current organization and its authentication policy accept
  `If-Organization-Match` to check the verified context. The choice operation only uses its
  existing request body. Current-organization reads are private and non-cacheable. Their numeric
  version tag remains available for `If-Match` writes.
- `404 session.not-found` of the choice of organization and of the change of the policy answers
  `401 auth.session-expired`: the session ended since its introspection.
- The choice of an organization relays `403 organization.mfa-required` (`details.organizationId`)
  when its policy requires two-step verification of the caller, who has none. On the routes on the
  current organization, the credential guard answers the same code when identity-service withholds
  it, before `403 organization.not-selected`.
- The policy is read and changed as the user of the current organization of the session; the
  change sends the session of the introspection (`?sessionId=`) for its recent authentication and
  relays `403 auth.reauthentication-required`, `403 organization.role-forbidden`,
  `409 auth.two-step-not-enabled` and `412 request.version-mismatch`. After a recent-authentication
  refusal, the adapter reads the confirmation methods with
  `GET /internal/v1/sessions/{sessionId}/recent-authentication`. An unavailable read preserves the
  original refusal. The adapter makes a single update attempt.
- The creation answers `201` with `Location: /v1/organization` and the `ETag` of the organization;
  the other answers carry the `ETag` of their `version`. `If-Match` is relayed unchanged; a
  blank one answers `400 request.invalid` before any call.
- Keyed creation (`@cadenway/contracts` 0.68.0). Without `Idempotency-Key`, the creation is
  unchanged. With one, the key must be a UUIDv7 (otherwise `400 request.invalid`, one issue on the
  header, before any call), and the creation goes to `POST /internal/v1/organization-creations`
  only, never to the plain route, and is never retried by the gateway.
  - `Idempotency-Key-Status` and `Retry-After` pass on as organization-service sent them, on the
    `201` and on its refusals (`404 user.not-synchronized`, `409 organization.slug-taken` and
    `idempotency.request-in-progress`, `422` of the address and `idempotency.key-reused` /
    `idempotency.key-expired`, `429 invitation.daily-limit-reached` and
    `organization.keyed-creation-limit-reached`). The internal HTTP client drops problem headers,
    so the organization-service client reads them through `observingFetch`
    (`src/infrastructure/http/response-observation.ts`), on this route only.
  - The gateway never adds `Idempotency-Key-Status`. Any keyed answer without it (a `401` or `403`
    of the internal token guard, a `400` of its validation, a `404` of a release without the route,
    a `5xx`, a `201` without it), no answer, or a refusal the public operation does not declare,
    leaves the outcome unknown: `503 upstream.unavailable` with `Retry-After: 10`.
  - `KeyedCreationProblemFilter` gives every `503` to a keyed request a `Retry-After`, the
    identity-service `503` of the credential guard included. The answers of the guards (`401`,
    `403`, `429 rate-limit.exceeded`, `503`) never carry `Idempotency-Key-Status`.
  - Deployment barrier: this release ships after organization-service serves the keyed route and
    before the web application sends keys; rolling it back while keys are sent reopens duplicate
    creations ("Deployment barrier" of the public operation). `GET /v1/me` advertises the routing
    with `Idempotency-Key-Support: organization-creation` (module `me`).
- The list of the organizations of the caller keeps `deletion` (`@cadenway/contracts` 0.56.0): on
  the owner's entry of an organization whose deletion is pending, its id and `deleteAt`, so that
  the picker offers to cancel it; `null` on the others; absent when organization-service leaves it
  out. Choosing an organization whose deletion is pending answers `404 organization.not-found`
  from identity-service, already relayed.
