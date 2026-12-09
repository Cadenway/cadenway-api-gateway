# Audit log

Owns the "Journal d'audit" routes of `openapi/public/organizations.yaml` (`@cadenway/contracts`
0.51.0): one page of the audit log of the current organization and its CSV export.
organization-service owns the log: it records the entries, applies their retention and decides
who may read them (owner and admins). The gateway decides none of it.

## Public entry points

This module exposes its HTTP routes. It publishes no TypeScript entry points to other modules.

| Entry point | Consumers |
| ----------- | --------- |
| None        | None      |

## API

| Public route                            | Internal call                                              |
| --------------------------------------- | ---------------------------------------------------------- |
| `GET /v1/organization/audit-log`        | `GET /internal/v1/audit-log` (organization-service)        |
| `GET /v1/organization/audit-log/export` | `GET /internal/v1/audit-log/export` (organization-service) |

## Decisions

- Session only: a personal API token gets `403 auth.api-token-not-accepted`; without a current
  organization, `403 organization.not-selected` (or `organization.mfa-required`) before any call.
  `If-Organization-Match` is checked before the call.
- The filters are validated with the public validator, made strict: an unknown parameter, `limit`
  or `cursor` on the export included, answers `400 request.invalid` before any call. `category` is
  comma-separated (`style: form`, `explode: false`); repeated parameters, which Express hands over
  as a list, are accepted as the same list. The filters, the cursor and `nextCursor` are relayed
  unchanged: organization-service refuses an inconsistent period and a cursor sent with other
  filters (`400 request.invalid`, relayed).
- The optional BCP 47 `language` of the export is relayed unchanged, and left out when the
  request has none: organization-service writes the headers and labels in French for `fr` or
  `fr-*`, in English otherwise. The gateway decides nothing on the tag.
- Every answer, errors included, carries `Cache-Control: private, no-store`
  (`createGatewayApplication`). The client checks the same header on the internal answers.
- The export is streamed, never buffered: the client checks the status, `text/csv`, the
  `private, no-store` and a safe `Content-Disposition` (`attachment; filename="<basename>.csv"`,
  no path segment, quote or control character) before the first byte, and the gateway answers
  `Content-Disposition` with the same basename. organization-service refuses before any byte
  (`422 audit-log.export-row-limit-reached`, `details.maxRows`, relayed). The gateway reads the
  first chunk before it starts the answer, so a stream that fails at once is answered as its
  problem (`503 upstream.*`) rather than a reset connection. A failure after the first byte closes
  the connection, so that no truncated file is kept; a client that goes away
  cancels the upstream body. The export route has its own request deadline of 120 seconds
  (`requestDeadlineMiddleware` in `AuditLogModule`, an incoming `X-Request-Timeout-Ms` ignored),
  as the task CSV export has: the internal call keeps its 2-second deadline for the response
  headers and reads the body within the time left. The list keeps the shared 10-second budget.
- Until organization-service serves an internal route (`404` with a code the route does not
  declare, such as `http.not-found`), the route answers `503 upstream.unavailable`
  (`details.service: organization-service`) with `Retry-After: 10`.
