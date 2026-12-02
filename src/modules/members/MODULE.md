# Members

Owns the member routes of `openapi/public/members.yaml` on the current organization: list and
read the members, change the role of a member and remove one. organization-service owns the
members and decides every role rule (guests do not read the list, nobody changes the role of the
owner or removes them, nobody becomes owner); the gateway decides none. identity-service owns the
status messages the reads add to each member.

## Public entry points

This module exposes its HTTP routes. It publishes no TypeScript entry points to other modules.

| Entry point | Consumers |
| ----------- | --------- |
| None        | None      |

## API

| Public route                    | Internal call                                                                                     | Credential                       |
| ------------------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------- |
| `GET /v1/members`               | `GET /internal/v1/members`, then `POST /internal/v1/status-messages/lookup` (identity)            | session, or token `members:read` |
| `QUERY /v1/members`             | `QUERY /internal/v1/members`, then `POST /internal/v1/status-messages/lookup` (identity)          | session, or token `members:read` |
| `GET /v1/members/{memberId}`    | `GET /internal/v1/members/{memberId}`, then `POST /internal/v1/status-messages/lookup` (identity) | session, or token `members:read` |
| `PATCH /v1/members/{memberId}`  | `PATCH /internal/v1/members/{memberId}`                                                           | session                          |
| `DELETE /v1/members/{memberId}` | `DELETE /internal/v1/members/{memberId}`                                                          | session                          |

## Decisions

- A personal API token without `members:read` gets `403 auth.scope-missing`, one on the session
  routes `403 auth.api-token-not-accepted`; a session without a current organization
  `403 organization.not-selected`. All before any call.
- On a route about one member, `404 organization.not-found` of organization-service (the caller
  left the organization) answers the `404 member.not-found` the public operation declares.
- `role` of the list is a comma-separated query parameter (`role=owner,admin`); `limit` is read
  from its text before the validator of the contract checks it.
- `If-Match` is relayed unchanged, a blank one refused with `400 request.invalid` before any
  call; the `ETag` of an answer is its `version`.
- `twoStepVerificationEnabled` (column "Deux étapes") is passed on as organization-service sends
  it: present for the owner and the admins, absent for anyone else. The gateway decides nothing
  about who sees it.
- `lastActiveAt` (column "Activité") is passed on the same way, `null` included: present for the
  owner and the admins, absent for anyone else, as organization-service sends it. The gateway
  only marks the requests that count (see "Member activity" in the auth module) and never
  computes the value.
- `statusMessage` and `statusMessageVersion` ("Message de statut") come from identity-service,
  read after organization-service answered, with the `userId` of the members of that answer only
  (`MemberStatusMessagesService`): identity-service does not check the memberships, so no account
  from the request, a cache or another organization is ever looked up. The lookup is signed for
  the user and organization of the request, skipped for an empty page, and retried once as a
  read. A result is matched to its member without regard to case; an account identity-service
  omits leaves both fields absent. The role change answers neither field and makes no lookup.
- Any failure of the lookup, a client error of identity-service included, answers `503` with
  `details.service: identity-service` (`MemberReadUnavailable`): never a page that looks as if
  nobody had a message. The client errors of organization-service are translated as before.
- The member reads answer `Cache-Control: private, no-store` (set for these paths in
  `createGatewayApplication`) and never `304`; their `ETag` stays the version of the membership,
  so a change of the status message moves `statusMessageVersion`, never the `ETag`.
- A session or a token whose organization is withheld for want of two-step verification gets
  `403 organization.mfa-required` from the credential guard, before the scope and the
  organization checks.
