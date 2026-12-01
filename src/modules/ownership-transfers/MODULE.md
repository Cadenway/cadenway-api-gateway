# Ownership transfers

Owns the transfer of ownership routes of `openapi/public/organizations.yaml`
(`@cadenway/contracts` 0.51.0): the owner's side on `/v1/organization/ownership-transfer` and the
proposed owner's side on `/v1/me/ownership-transfers`. organization-service owns the transfers and
decides every rule from its own members; identity-service decides whether the session
authenticated recently. The gateway makes only the two checks the contract gives it.

## Public entry points

This module exposes its HTTP routes. It publishes no TypeScript entry points to other modules.

| Entry point | Consumers |
| ----------- | --------- |
| None        | None      |

## API

| Public route                                           | Internal call                                                                                                                              |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /v1/organization/ownership-transfer`              | `GET /internal/v1/organization/ownership-transfer`                                                                                         |
| `POST /v1/organization/ownership-transfer`             | `GET /internal/v1/sessions/{sessionId}/recent-authentication` (identity-service), then `POST /internal/v1/organization/ownership-transfer` |
| `DELETE /v1/organization/ownership-transfer`           | `DELETE /internal/v1/organization/ownership-transfer`                                                                                      |
| `GET /v1/me/ownership-transfers`                       | `GET /internal/v1/users/{userId}/ownership-transfers`                                                                                      |
| `POST /v1/me/ownership-transfers/{transferId}/accept`  | `POST /internal/v1/users/{userId}/ownership-transfers/{transferId}/accept`                                                                 |
| `POST /v1/me/ownership-transfers/{transferId}/decline` | `POST /internal/v1/users/{userId}/ownership-transfers/{transferId}/decline`                                                                |

## Decisions

- Session only: a personal API token gets `403 auth.api-token-not-accepted`. The owner's routes
  need a current organization and check `If-Organization-Match`; the proposed owner's routes work
  without one and name the user of the session. Their internal token carries the verified user
  and no organization or role (actor `user`, no organization, as the internal contract says),
  even when the session has selected an organization.
- The request runs its checks in the order of the contract, after the session, the cross-site
  check, the current organization and `If-Organization-Match`:
  1. the caller is the owner, from the role of the introspection: anybody else gets
     `403 organization.role-forbidden` before any call (`AuthorizeOwnershipTransfer`);
  2. identity-service confirms a recent authentication of the session, asked with a token signed
     for the user without an organization or a role (actor `user`, no organization): otherwise
     `403 auth.reauthentication-required` with `details.methods` and organization-service is not
     called; a session that ended since its introspection (`404 session.not-found`) is
     `401 auth.session-expired`;
  3. `Idempotency-Key`, required (`400 request.invalid` with an issue on the header);
  4. `If-Match`, relayed unchanged (a blank one is `400 request.invalid`);
  5. the body, then organization-service (owner again, key, version, member, role).
- The request is retried once after a connection error or a `503`: its key replays the original
  `201`. `409 ownership-transfer.replay-superseded` (`details.transferId`),
  `409 idempotency.request-in-progress`, `412 request.version-mismatch`,
  `422 ownership-transfer.recipient-ineligible` (`details.role`) and `422 idempotency.key-reused`
  are relayed, and so is `429 rate-limit.exceeded` once the organization made 60 transfer
  requests in the last hour (a fresh key only), with `details.nextAvailableAt` and a
  `Retry-After` derived from it (`@cadenway/contracts` 0.52.1). The acceptance and the decline are never retried (a repeat answers
  `409 ownership-transfer.not-pending`). The cancellation is never retried either, although it is
  a `DELETE`: it cancels whatever transfer is pending, so a repeat after a cancellation whose answer
  was lost could cancel a transfer requested in between. Only the reads are retried.
- Titles: `404 ownership-transfer.not-found` of the owner's read is "Aucun transfert de propriété
  en attente.", the proposed owner's "Demande de transfert introuvable.";
  `409 ownership-transfer.not-pending` is titled after `details.status` (`expired`, `cancelled`),
  the reason phrase otherwise.
- Every answer of both sides carries `Cache-Control: private, no-store`, errors included
  (`createGatewayApplication`).
- Rollout: organization-service enables the transfer routes once identity-service, task-service
  and realtime-gateway consume `organization.ownership-transferred.v1`. Until then (`404` with a
  code the route does not declare, such as `http.not-found`) every route answers
  `503 upstream.unavailable` (`details.service: organization-service`) with `Retry-After: 10`.
