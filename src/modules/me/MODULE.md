# Current account

Owns the public current-user HTTP operations under `/v1/me`: the account and its profile
(`GET /v1/me`, `PATCH /v1/me`), the status message of the account (`GET`, `PUT` and
`DELETE /v1/me/status-message`, `StatusMessageController`) and the security of the account
(`PUT /v1/me/password`, `POST /v1/me/email-change` and its `confirmation`, `POST /v1/me/deletion`).
Reads and changes the account of the verified session using the Identity ports (`IdentityUsers`,
`IdentityStatusMessages`); identity-service checks the values, the version, the passwords, the
codes and the recent authentication, and computes the expiry of a status message.

## Public entry points

This module exposes its HTTP routes. It publishes no TypeScript entry points to other modules.

| Entry point | Consumers |
| ----------- | --------- |
| None        | None      |

## Decisions

- Session only: a personal API token gets `403 auth.api-token-not-accepted` from the credential
  guard of `auth`.
- The `200` of `GET /v1/me` carries `Idempotency-Key-Support: organization-creation`, exposed to
  the allowed web origins: this release sends every keyed `POST /v1/organizations` to
  `POST /internal/v1/organization-creations` (module `organizations`). Error answers never carry
  it. Drop the name before any release that would stop routing keyed creations so.
- `404 user.not-found` of identity-service, on any route, answers `401 auth.session-expired`:
  the public routes declare no `404`, and the session can no longer be used. The routes about the
  security of the account send identity-service the session the introspection returned
  (`sessionId` in the body), and answer its `404 session.not-found` the same way: the session
  ended after its introspection.
- `403 auth.reauthentication-required` of identity-service (change of address, deletion, and the
  password change of an account with two-step verification, which needs a recent two-step proof
  before the current password is checked) is forwarded with its `details.methods` and its English
  title; the gateway decides nothing about the recent authentication.
- The deletion clears the session cookie on its `202`: identity-service has revoked every session
  of the account. A refused deletion leaves the cookie. Its internal body holds only the
  introspected session, so an internal `400` is a defect, answered `503 upstream.failed`.
- The password change is not retried after a connection error or a `503`, although it is a
  `PUT`: a change already applied would be repeated with a current password that no longer
  works, counting a failure towards the lockout.
- An older identity-service that omits `displayName`, `jobTitle` or `timeZone` is answered with
  the defaults of the contract (`null`, `null`, `Europe/Paris`) by the shared `toCurrentUser`;
  `passwordChangedAt` is passed on when identity-service sends it and left out otherwise.
- The preferences of the account (`dateFormat`, `weekStart`, `listDensity`, `reducedMotion`,
  `singleKeyShortcuts`, `@cadenway/contracts` 0.50.0) are passed on by `toCurrentUser` exactly as
  identity-service sends them, extensible values included, and never defaulted: the contract makes
  their absence the sign that the server cannot save them, so an identity-service older than
  0.50.0 is answered without them. `PATCH /v1/me` checks them with the closed enums and booleans of
  the public validator (`null` or an unknown value answers `400 request.invalid` before any call)
  and forwards each one present, member by member, in the patch of
  `PATCH /internal/v1/users/{userId}`. Deploy order: identity-service with the preferences before
  the web application offers them; this gateway release can ship first.
- Passwords and codes are never logged.

## Status message

| Public route                   | Internal call (identity-service), actor `user`      | Answer         |
| ------------------------------ | --------------------------------------------------- | -------------- |
| `GET /v1/me/status-message`    | `GET /internal/v1/users/{userId}/status-message`    | `200` + `ETag` |
| `PUT /v1/me/status-message`    | `PUT /internal/v1/users/{userId}/status-message`    | `200` + `ETag` |
| `DELETE /v1/me/status-message` | `DELETE /internal/v1/users/{userId}/status-message` | `204` + `ETag` |

- `userId` is the user of the introspected session, never an id of the request. Session only, as
  the other routes of the module.
- `If-Match` is optional. The gateway checks it against the public pattern (`"<version>"`; a
  weak tag, `*`, a list or a bare number answers `400 request.invalid` before any call) and relays
  it unchanged; identity-service compares it and answers `412 request.version-mismatch` with
  `details.version`, which is relayed. The `PUT` body is checked strictly with the generated
  validator (`SetStatusMessageBody`: every member required, no other member, a text of 80 UTF-16
  code units at most with a visible character), then rebuilt member by member.
- `ETag` on the `200` of the read and of the save is `"<version>"` of the body, set by the
  `EtagInterceptor` of the kit; on the `204` of the clear it is the one identity-service sent,
  checked as a strong version (absent or malformed: `503 upstream.failed`). Every answer, errors
  and malformed JSON bodies included, carries `Cache-Control: no-store`.
- The read, like `GET /v1/me` and every other public read, is always answered in full, never with
  the undeclared `304`: `unconditionalRead` drops `If-None-Match` and `If-Modified-Since` of every
  `GET` before any route (see the [public edge](../../../docs/integration.md#public-edge)). An
  expiry does not move the version, and another account can have the same version, so the `ETag`
  is not a cache validator of the representation.
- Accepted client errors of identity-service: `400 request.invalid` and
  `412 request.version-mismatch` on `PUT` and `DELETE`, none on `GET`. `404 user.not-found` is
  `401 auth.session-expired`; any other client error, such as the `404 http.not-found` of an
  identity-service that does not serve these routes yet, is `503 upstream.failed`.
- The save and the clear are not retried after a connection error or a `503`, although they are
  `PUT` and `DELETE`: one already applied moves the version, so a conditional retry would answer a
  misleading `412`. The web application reads the message again when the outcome is unknown. The
  read is retried once, as any `GET`.
- The text of a message is never logged.
