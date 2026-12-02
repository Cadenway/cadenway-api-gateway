# Imports

This capability serves the onboarding import of `openapi/public/imports.yaml`: Trello, Jira and CSV
files brought into a space. task-service owns imports and decides every rule; storage-service signs
and keeps the uploaded file. The gateway coordinates the upload, validates both sides against the
contracts and translates the declared problems.

## Public entry points

This module exposes HTTP routes and publishes no TypeScript entry points to other modules.

| Entry point | Consumers |
| ----------- | --------- |
| None        | None      |

## API

| Public route                          | Internal call                                                                                                                    |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `POST /v1/import-uploads`             | `POST /internal/v1/import-uploads` (task-service), then `POST /internal/v1/import-sources/{uploadId}/transfer` (storage-service) |
| `POST /v1/imports`                    | `POST /internal/v1/imports`                                                                                                      |
| `GET /v1/imports`                     | `GET /internal/v1/imports`                                                                                                       |
| `GET /v1/imports/{importId}`          | `GET /internal/v1/imports/{importId}`                                                                                            |
| `POST /v1/imports/{importId}/columns` | `POST /internal/v1/imports/{importId}/columns`                                                                                   |
| `POST /v1/imports/{importId}/start`   | `POST /internal/v1/imports/{importId}/start`                                                                                     |
| `POST /v1/imports/{importId}/cancel`  | `POST /internal/v1/imports/{importId}/cancel`                                                                                    |
| `GET /v1/imports/{importId}/report`   | `GET /internal/v1/imports/{importId}/report`                                                                                     |

## Decisions

- Session only: a personal API token gets `403 auth.api-token-not-accepted`, a session without a
  current organization `403 organization.not-selected` (or `organization.mfa-required`) and a write
  from another site `403 auth.csrf-rejected`, before any call. `If-Organization-Match` is checked
  next, then the rate limit of the session. Every route acts on the current organization, so a
  session request counts as member activity.
- The upload is reserved by task-service first, as the verified user, then Storage signs exactly
  that reservation (its id, trimmed file name, media type, length and expiry) for the same user and
  organization. A refused reservation never reaches Storage. Storage's own refusals of the
  declaration take the codes of the public route (`import.file-too-large`,
  `import.file-type-unsupported`); a Storage `400` is about what the gateway built and answers
  `503 upstream.failed`; `503 storage.unavailable` is relayed. The signed capability must name the
  same upload, never outlive the reservation, carry `no-store` and send to a plain form destination;
  its URL and fields are never logged. The answer carries `Location: /v1/import-uploads/<uploadId>`
  and `Cache-Control: no-store`.
- `Idempotency-Key` is validated and relayed unchanged on the reservation and the creation; a
  keyed call is retried once after a connection error or a `503`, since task-service replays it,
  and Storage replays the signing of the same reservation. `If-Match` is validated against the
  contract pattern and relayed on the column remapping, the start and the cancellation, which are
  sent once.
- The reservation always carries a key. A person holds 5 unused reservations at most, and a
  reservation whose signing failed (Storage down, a refused capability) still counts: without a
  key, a browser retrying through an outage would reserve again on each attempt and soon answer
  `409 import.upload-limit-reached`. When the client sends none, the gateway derives
  `cw-gateway-upload.v1.<SHA-256, base64url>` over the verified user and organization, the
  declaration (source, trimmed file name, media type, length) and the index of the ten-minute UTC
  window; retries of one declaration in one window replay one reservation, and Storage signs that
  same reservation again. Another file, or the next window, reserves anew. The prefix sets derived
  keys apart from the keys clients choose, and the hash covers the caller, so a client could only
  ever reproduce a key of its own. The derived key is never logged. A reservation that is never
  used still lapses one hour after it was made, as task-service decides.
- Every answer carries `ETag` from the import version, checked against task-service's strong
  `ETag`; the creation answers `Location: /v1/imports/<importId>`. Every answer, errors included,
  carries `Cache-Control: private, no-store`, but the signed upload.
- The report is streamed, never buffered, as `text/csv; charset=utf-8`. task-service's
  `Content-Disposition` is read per RFC 6266: an `attachment` whose every file name (`filename`,
  quoted or not, and UTF-8 `filename*`) is `import-<importId>.csv`, in any equivalent
  serialization; the answer then names the report `attachment; filename="import-<importId>.csv"`.
  Refusals come before the first byte; a failure after it closes the connection.
- While task-service does not serve an import route (`TASK_IMPORTS_ENABLED` off, or an older
  release answering `404 http.not-found`), or Storage does not serve the signing, the route
  answers `503 upstream.unavailable` with `Retry-After`. Only the client errors each operation
  declares are relayed, with their details; any other is `503 upstream.failed`.
  `access.role-insufficient` takes the title of the import contract on the creation and the start.
