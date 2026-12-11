# Gateway authentication

Owns request authentication, the scopes of personal API tokens, the organization context of a
request, cross-site validation, the verified actor context and the browser-facing federated
sign-in flow. Identity owns sessions, personal API tokens and provider verification. The outbound
adapters delegate to the technical Identity client exported by the shared clients module.

## Public entry points

| Entry point                                        | Consumers                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| auth.module                                        | auth-routes, me, sessions, two-step-verification, sign-in-providers, organizations, members, invitations, invitation-links, ownership-transfers, organization-deletion, audit-log, api-tokens, spaces, lists, tasks, access, archives, trash, comments, watchers, dependencies, task-templates, saved-views, favorites, notification-preferences, inbox, reminders, realtime-tickets, profile-media, documents, search, billing, automations, webhooks, site, imports |
| public/session/csrf-guard                          | auth-routes, invitation-links                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| public/credential/credential-guard                 | auth-routes, me, sessions, two-step-verification, sign-in-providers, organizations, members, invitations, invitation-links, ownership-transfers, organization-deletion, audit-log, api-tokens, spaces, lists, tasks, access, archives, trash, comments, watchers, dependencies, task-templates, saved-views, favorites, notification-preferences, inbox, reminders, realtime-tickets, profile-media, documents, search, billing, automations, webhooks, site, imports |
| public/credential/prepare-credential-introspection | auth-routes, me, sessions, two-step-verification, sign-in-providers, organizations, members, invitations, invitation-links, ownership-transfers, organization-deletion, audit-log, api-tokens, spaces, lists, tasks, access, archives, trash, comments, watchers, dependencies, task-templates, saved-views, favorites, notification-preferences, inbox, reminders, realtime-tickets, profile-media, documents, search, billing, automations, webhooks, site, imports |
| public/session/verify-session                      | auth-routes, me, sessions, two-step-verification, sign-in-providers, organizations, members, invitations, invitation-links, ownership-transfers, organization-deletion, audit-log, api-tokens, spaces, lists, tasks, access, archives, trash, comments, watchers, dependencies, task-templates, saved-views, favorites, realtime-tickets                                                                                                                              |
| public/api-token/verify-api-token                  | auth-routes, me, sessions, two-step-verification, sign-in-providers, organizations, members, invitations, invitation-links, ownership-transfers, organization-deletion, audit-log, api-tokens, spaces, lists, tasks, access, archives, trash, comments, watchers, dependencies, task-templates, saved-views, favorites, realtime-tickets                                                                                                                              |
| public/reporting/sprint-report-cursor              | tasks                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| public/reminder/reminder-cursor                    | reminders                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

`CredentialGuard` is published for the route modules; the `VerifySession` and `VerifyApiToken`
providers are exported because a module that applies the guard instantiates it in its own
injector. Route handlers declare the security of their public operation with
`CredentialGuard.requires` and read the verified credential attached to the request.

## Decisions

- A Sprint report cursor given to a caller is a bounded envelope signed by the gateway and
  bound to the verified organization and account, list, date and time zone. The signing
  input is separate from JWT signing input. A signing-key rotation invalidates earlier
  envelopes. Task still validates its inner cursor and checks current access on every page.
- The security of each operation is copied from `openapi/public/` onto its handler and checked
  against the shipped specs by `operation-security.validation.spec.ts`: a route the contract does
  not declare, or a security that differs from it, fails the unit tests.
- Candidate sessions and well-formed personal API tokens acquire a slot in the shared credential
  admission policy before verification. The slot is released even when Identity fails. Session
  verification remains uncached and each credential keeps its own request quota.
- A request with `Authorization: Bearer` is authenticated with that token alone; the cookie is
  ignored. The sign-out, whose credential is optional, ignores the bearer token instead.
- The token is introspected before the operation is checked, so an inactive token answers
  `401 auth.api-token-invalid` on every route, and an active one on a session-only route
  `403 auth.api-token-not-accepted`.
- Failed bearer tokens are limited per client address (decision 2 of the P2b security
  follow-ups): `VerifyApiToken` asks its `BearerFailureLimit` port, bound to the counters of
  `rate-limit`, before anything else, and answers `throttled` once the address failed 10 times in
  the current minute, so the guard answers `429 rate-limit.exceeded` with `Retry-After` without an
  introspection, whatever the token. A malformed token, or one the introspection does not find
  active, counts one failure and answers `401 auth.api-token-invalid`. A verified token counts
  none and keeps only the per-token limit. `VerifyApiToken` is a command because it records those
  failures.
- The cross-site check applies to requests authenticated by the cookie: an exact `Origin` and
  `Content-Type: application/json`. A bodiless `DELETE` and the explicitly opted-in bodyless
  Inbox and reminder POST operations pass on `Origin` alone without a media type or request body.
  The first-party sign-in and registration POSTs of `openapi/public/auth.yaml` apply `CsrfGuard`
  regardless of the current session.
- Federated sign-in starts and finishes with the same cross-site guard. The two provider callbacks
  accept a signed-out browser carrying its dedicated flow cookie, validate raw callback fields, and
  delegate to Identity. The SAML form needs a `SameSite=None` flow cookie. Both callbacks redirect to
  the configured Webapp continuation with a short-lived `SameSite=Lax` receipt. Only successful
  redemption sets the usual session cookie. A two-step challenge follows the existing sign-in flow.
- The callbacks route a receipt by its `intent`: `link` (a flow started by
  `POST /v1/me/sign-in-providers/linking` of `sign-in-providers`) redirects to
  `FEDERATED_LINK_CONTINUATION_URL`, and an absent intent, which identity-service sends for every
  sign-in flow and which an older identity-service always sends, to `FEDERATED_CONTINUATION_URL`.
  A callback checks the sign-in continuation before consuming the flow. The link continuation is
  validated when set and then requires the sign-in one on the same origin; unset, no link flow
  starts. A link receipt while it is unset (a flow started before a configuration change) goes to
  the sign-in continuation, where the finish is refused with the stable
  `422 auth.federated-sign-in-refused`, and is logged without the receipt.
- A callback reads a receipt's `purpose` before its `intent`: `reauthentication` (a SAML flow
  started by `POST /v1/auth/reauthentication/sso` of `auth-routes`) redirects to
  `FEDERATED_REAUTHENTICATION_CONTINUATION_URL`, and `desktop-handoff-approval` (a SAML flow
  started by `POST /v1/auth/desktop/handoffs/approvals/sso` of `auth-routes`) redirects to
  `FEDERATED_DESKTOP_APPROVAL_CONTINUATION_URL`, whatever the intent. Each continuation is
  validated when set and then requires the sign-in one on the same origin. A re-authentication or
  desktop approval receipt while its continuation is unset, or a receipt of a `purpose` the
  gateway does not know, is refused with
  `422 auth.federated-sign-in-refused`, without a redirect or a receipt cookie, and logged without
  the receipt. The flow and receipt cookies are the shared helpers of
  `src/presentation/http/session/federated-cookies.ts`, which the link start and finish use too. A
  link receipt that still reached the sign-in finish is refused there by identity-service.
- Member activity ("Member activity" of `openapi/internal/identity-service.yaml`): the session
  introspection carries `recordActivity: true` when the matched operation acts on the current
  organization (`organization: true`) and does not opt out with `memberActivity: false`, and
  leaves the marker out otherwise. The opt-outs are the organization routes the contract
  excludes: `POST /v1/realtime/tickets`, `GET /v1/organization`, `/v1/api-tokens…` and the
  routes below `/v1/me` (onboarding, favorites, my tasks and home). `operation-security.validation.spec.ts` derives them
  from the specs, so a new route counts unless the contract excludes it. A personal API token is
  never marked. identity-service decides whether a window is recorded (only when the active
  answer gives the session that organization); the gateway decides nothing more.
- The organization and role of a request come from the introspection only, into the internal
  token; the gateway never decides a role rule.
- Operations that opt in with `organizationPrecondition` compare an optional
  `If-Organization-Match` to that same verified context after rate limiting and before any
  business call. The header is a single, case-insensitive UUIDv7. Malformed or repeated values
  answer `400 request.invalid`; a valid mismatch answers `412 organization.context-changed`
  with no resource details and `Cache-Control: private, no-store`. Absence keeps the verified
  organization and the operation's existing version precondition.
- A `withheldOrganization` of either introspection (two-step verification required by the policy
  of the organization, decision of P2c-2) is checked before the organization and scope checks: a
  session answers `403 organization.mfa-required` with `details.organizationId` on the operations
  on the current organization, and a personal API token on every operation it may call, after
  `403 auth.api-token-not-accepted` and before `403 auth.scope-missing`. A withheld session still
  reaches the routes that need no organization, without any organization context. A code the
  public contracts do not declare is answered `403 organization.not-selected` (session) or
  `403 auth.scope-missing` (token), never as is.
