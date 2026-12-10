# Sign-in providers

Owns the routes of the tag `sign-in-providers` of `openapi/public/auth.yaml`: the social
providers this deployment offers (`GET /v1/auth/sign-in-providers`), and the provider accounts
linked to the account of the signed-in person under `/v1/me/sign-in-providers` (list, link and
removal). identity-service owns the provider configuration (`SOCIAL_SIGN_IN_CONFIG`), the links,
the federated flow of intent `link` and every rule about them: which providers are enabled, the
order of the checks of the link start, the conflicts of the finish, and the last sign-in method of
the removal, with its live SAML membership check. The gateway decides none of it. The provider
callback shared with the sign-in, and its routing by the `intent` of the receipt, belong to `auth`.

## Public entry points

This module exposes its HTTP routes. It publishes no TypeScript entry points to other modules.

| Entry point | Consumers |
| ----------- | --------- |
| None        | None      |

## API

| Public route                                   | Internal call                                                          |
| ---------------------------------------------- | ---------------------------------------------------------------------- |
| `GET /v1/auth/sign-in-providers`               | `GET /internal/v1/auth/sign-in-providers`                              |
| `GET /v1/me/sign-in-providers`                 | `GET /internal/v1/users/{userId}/sign-in-providers`                    |
| `POST /v1/me/sign-in-providers/linking`        | `POST /internal/v1/users/{userId}/sign-in-providers/linking`           |
| `POST /v1/me/sign-in-providers/linking/finish` | `POST /internal/v1/users/{userId}/sign-in-providers/linking/finish`    |
| `DELETE /v1/me/sign-in-providers/{provider}`   | `POST /internal/v1/users/{userId}/sign-in-providers/{provider}/unlink` |

The enabled list is called as the actor `anonymous`. Every other call carries the user the
introspection returned, without an organization (`accountClaims`), and, in the body, the session
of the request (`sessionId`) and, for the finish and the removal, the browser (`client`) for the
security emails.

## Decisions

- `GET /v1/auth/sign-in-providers` needs no credential (`security: []`) and counts against the
  limit of the client address. The routes under `/v1/me` are session only: a personal API token
  gets `403 auth.api-token-not-accepted`. No route acts on an organization, so none is a member
  activity request (`recordActivity` is never set, as for every route below `/v1/me`).
- Rollout: the gateway ships before identity-service serves the internal routes. Until then
  identity-service answers a `404` with none of the declared codes (`http.not-found`), and every
  route answers `503 upstream.unavailable` (`details.service` is `identity-service`) with
  `Retry-After: 30`.
- `404 session.not-found` and `404 user.not-found` mean the session of the request ended after its
  introspection: `401 auth.session-expired`. `404 sign-in-provider.not-found` of the removal is
  relayed as is. `403 auth.reauthentication-required` (start and removal), the `409` and `422`
  codes of the contract are relayed with `details` and the English title of the contract
  (`PROBLEM_TITLES`). An internal `400` is a defect: `503 upstream.failed`. The `503
organization.unavailable` of the removal reaches the browser as `503 upstream.unavailable` for
  identity-service, like every other `503`.
- The link start fails closed with `503 upstream.unavailable` while `FEDERATED_LINK_CONTINUATION_URL`
  is not configured, before any flow is created: the variable is optional, validated when set,
  and requires `FEDERATED_CONTINUATION_URL` on the same origin, so a gateway that only continues
  sign-ins still starts and creates no link receipt. On success it sets the browser binding in
  `__Host-cw_federated_flow` (`SameSite=Lax`, at most 10 minutes) and expires any previous receipt,
  as the federated sign-in start does; the binding never reaches JSON or a log line.
- The link finish expires `__Host-cw_federated_receipt` on every outcome: a module middleware sets
  the expired cookie before the guards, and the handler sets it again. Without a receipt it answers
  `422 auth.provider-link-expired` without calling identity-service. A link answers `201` with
  `Location: /v1/me/sign-in-providers/<provider>`.
- Every answer carries `Cache-Control: no-store`; the link start and finish carry
  `private, no-store` (`FederatedNoStore`), set by the gateway application on their paths so that
  body parser errors carry it too.
- None of the writes is retried: a new flow replaces the previous one, and a receipt or a removal
  may already have been applied. The two reads are retried once by the internal HTTP client.
