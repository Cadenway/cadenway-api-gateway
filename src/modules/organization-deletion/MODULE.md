# Organization deletion

Owns the deletion routes of `openapi/public/organizations.yaml` (`@cadenway/contracts` 0.56.0):
the owner's side on `/v1/organization/deletion-impact` and `/v1/organization/deletion`, and the
owner's pending deletions, from outside the organization, on `/v1/me/organization-deletions`.
organization-service owns the deletions and decides every rule from its own members;
identity-service decides whether the session authenticated recently; task-service and
billing-service give the content and storage numbers of the impact. The gateway makes only the
checks the contract gives it and composes the impact.

## Public entry points

This module exposes its HTTP routes. It publishes no TypeScript entry points to other modules.

| Entry point | Consumers |
| ----------- | --------- |
| None        | None      |

## API

| Public route                                                   | Internal calls                                                                                                                                                                                 |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /v1/organization/deletion-impact`                         | `GET /internal/v1/organization/deletion-impact`, then in parallel `GET /internal/v1/organizations/current/counts` (task-service) and `GET /internal/v1/billing/subscription` (billing-service) |
| `POST /v1/organization/deletion`                               | `GET /internal/v1/sessions/{sessionId}/recent-authentication` (identity-service), then `POST /internal/v1/organization/deletion`                                                               |
| `GET /v1/me/organization-deletions`                            | `GET /internal/v1/users/{userId}/organization-deletions`                                                                                                                                       |
| `POST /v1/me/organization-deletions/{deletionId}/cancellation` | `POST /internal/v1/users/{userId}/organization-deletions/{deletionId}/cancellation`                                                                                                            |

## Decisions

- Session only: a personal API token gets `403 auth.api-token-not-accepted`. The owner's routes
  need a current organization and check `If-Organization-Match`; the list and the cancellation
  work without one (nobody has the context of an organization whose deletion is pending) and name
  the user of the session. Their internal token carries the verified user and no organization or
  role (`accountClaims`), even when the session has selected an organization. The cancellation
  needs no recent authentication.
- **Impact.** organization-service is the main part: it checks the owner and counts the members
  and guests, and its failure fails the route (`403 organization.role-forbidden`,
  `404 organization.not-found`, `503`). Only after its answer, task-service
  (`getOrganizationCountsInternal`, owner only) and billing-service
  (`storage.attachmentBytesUsed` of `getBillingSubscriptionInternal`) are read in parallel, each
  within 800 ms and cancelled past it. A part that fails, whatever the error, or does not answer
  in time is `null` and named in `partial` (`content`, `storage`), as the contract allows. The
  internal answers of organization-service and task-service must carry
  `Cache-Control: private, no-store`.
- **Scheduling.** The request runs its checks in the order of the contract, after the session,
  the cross-site check, the current organization and `If-Organization-Match`:
  1. the caller is the owner, from the role of the introspection: anybody else gets
     `403 organization.role-forbidden` before any call (`AuthorizeOrganizationDeletion`);
  2. identity-service confirms a recent authentication of the session, asked with a token signed
     for the user without an organization or a role: otherwise
     `403 auth.reauthentication-required` with `details.methods` and organization-service is not
     called; a session that ended since its introspection (`404 session.not-found`) is
     `401 auth.session-expired`;
  3. `Idempotency-Key`, required (`400 request.invalid` with an issue on the header);
  4. `If-Match`, relayed unchanged (a blank one is `400 request.invalid`);
  5. the body (`confirmationName`), then organization-service (owner again, key, version,
     confirmation, pending deletion).
- **Retries.** The reads are retried once after a connection error or a `503`. The scheduling and
  the cancellation are sent once and never retried: a lost answer to a scheduling leaves the
  organization out of every context, so the web application reads
  `GET /v1/me/organization-deletions` instead, and a repeated cancellation would answer `404`.
- Relayed as declared: `409 organization.deletion-scheduled` (`details.deleteAt`),
  `409 organization.deletion-replay-superseded` (`details.deletionId`),
  `409 idempotency.request-in-progress`, `412 request.version-mismatch`,
  `422 organization.deletion-confirmation-mismatch`, `422 idempotency.key-reused` and
  `404 organization-deletion.not-found`, with the English titles of the contract. Any other client
  error, `404 user.not-found` included, is `503 upstream.failed`.
- Every answer of these routes, errors included, carries `Cache-Control: private, no-store`
  (`createGatewayApplication`).
- Rollout: organization-service enables the four deletion routes once every affected service
  consumes the deletion events. Until then (`404` with a code the route does not declare, such as
  `http.not-found`) every route answers `503 upstream.unavailable`
  (`details.service: organization-service`) with `Retry-After: 10`, and the impact reads neither
  task-service nor billing-service.
