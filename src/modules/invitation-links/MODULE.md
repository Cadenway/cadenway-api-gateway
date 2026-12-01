# Invitation links

Owns the invitation link routes of `openapi/public/members.yaml` (`@cadenway/contracts` 0.51.0):
the reusable invitation link of the current organization (read, create, disable, regenerate) and
joining an organization with a link (inspection without a session, acceptance).
organization-service owns the link and decides every rule (who may manage it, the token, its
expiry, its domain, the seats); the gateway decides none.

## Public entry points

This module exposes its HTTP routes. It publishes no TypeScript entry points to other modules.

| Entry point | Consumers |
| ----------- | --------- |
| None        | None      |

## API

| Public route                                       | Internal call                                                                        |
| -------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `GET /v1/organization/invitation-link`             | `GET /internal/v1/organization/invitation-link`                                      |
| `POST /v1/organization/invitation-link`            | `POST /internal/v1/organization/invitation-link`                                     |
| `DELETE /v1/organization/invitation-link`          | `DELETE /internal/v1/organization/invitation-link`                                   |
| `POST /v1/organization/invitation-link/regenerate` | `POST /internal/v1/organization/invitation-link/regenerate`                          |
| `POST /v1/invitation-links/inspection`             | `POST /internal/v1/invitation-links/inspection` as the actor `anonymous`             |
| `POST /v1/invitation-links/acceptance`             | `POST /internal/v1/users/{userId}/invitation-links/acceptance` with the session user |

## Decisions

- The routes of the current organization are session only and need a current organization,
  checked before any call, then `If-Organization-Match`. Every answer, errors included, carries
  `Cache-Control: private, no-store`: it holds the token.
- The creation and the regeneration require `Idempotency-Key` (1 to 255 visible ASCII characters,
  otherwise `400 request.invalid` with an issue on the header, before any call), relayed
  unchanged. Both are retried once after a connection error or a `503`, like the keyed invitation
  batch: the key makes a repeat replay the answer, never rotate the token again.
  `409 invitation-link.replay-superseded` (`details.invitationLinkId`),
  `409 idempotency.request-in-progress` and `422 idempotency.key-reused` are relayed; the last two
  keep the reason phrase of their status. A fresh key once the organization made 60 creations
  (or 60 regenerations) in the last hour is `429 rate-limit.exceeded` from organization-service,
  relayed with `details.nextAvailableAt` and a `Retry-After` derived from it (`@cadenway/contracts`
  0.52.1); a replay is never limited. The disabling is never retried, although it is a
  `DELETE`: it disables whatever link is current, so a repeat after a disabling whose answer was
  lost could disable a link created in between. The acceptance is never retried; the read and the
  inspection are.
- On the read and the regeneration, whose `404` declares only `invitation-link.not-found`, a caller
  who left the organization (`404 organization.not-found`) gets that code.
- The inspection needs no session (`security: []`): `CsrfGuard` requires an allowed `Origin` and
  `Content-Type: application/json`, `CredentialGuard` reads neither the cookie nor a bearer token
  (a session sent is ignored), and `RateLimitGuard` counts it on the client address, 60 per
  minute, as the other routes without a credential. It is called as the actor `anonymous`, never
  `user`, and is retried once (a read). Its answers carry `Cache-Control: no-store`, a malformed
  body included.
- The acceptance is session only, needs no current organization, names the user of the session
  and is never retried. Its internal token carries the verified user and no organization or role,
  even when the session has selected one. `403 invitation-link.email-domain-mismatch` is titled with the domain of
  `details.allowedEmailDomain`; `404 user.not-found` (a path user that is not the actor) cannot
  follow from a request and answers `503 upstream.failed`.
- The token travels in the body only and is never logged. Bodies are strict
  (`additionalProperties: false`).
- Until organization-service serves an internal route, the route answers
  `503 upstream.unavailable` (`details.service: organization-service`) with `Retry-After: 10`.
