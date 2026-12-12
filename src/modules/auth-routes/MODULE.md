# Public authentication routes

Owns the public sign-in (with its two-step challenge), sign-up, code, sign-out, password reset and
re-authentication (including at the company SSO) and desktop sign-in handoff HTTP operations
under `/v1/auth`. Delegates account and session operations to Identity through an owned
port.

## Public entry points

This module exposes its HTTP routes. It publishes no TypeScript entry points to other modules.

| Entry point | Consumers |
| ----------- | --------- |
| None        | None      |

## Decisions

- The password reset (`POST /v1/auth/password-reset`, its `inspection` and its `confirmation`)
  carries no session (`security: []`): it is counted on the client address like the sign-in
  flows, and it never signs in. The reset token arrives in the body, never in a URL: the link
  keeps it in its fragment (`#token=`), which only the browser reads.
- `POST /v1/auth/reauthentication` needs the session, so `ReauthenticationController` serves it
  with the guards of the session routes (`CredentialGuard`, `RateLimitGuard`) and without
  `CsrfGuard`: the credential guard applies the cross-site check to a cookie request, and a
  personal API token, which needs no `Origin`, gets `403 auth.api-token-not-accepted`. The gateway
  sends identity-service the session the introspection returned, in the path.
  `404 session.not-found` means that session ended after its introspection:
  `401 auth.session-expired`.
- `POST /v1/auth/sign-up` forwards the optional `language` to `signUpInternal` exactly as the
  request carried it (`FR-ca` stays `FR-ca`) and omits it when the request had none: the gateway
  never picks a default nor reads the tag; identity-service decides the account language (`en`
  without one). Deploy order: identity-service accepting `language` first, then this gateway
  release.
- The routes that sign in pass `deletionCancelled` on when identity-service sends it.
- The two sign-ins (password, email code) send the trusted device cookie
  `__Host-cw_trusted_device` as `trustedDeviceToken` when it holds 1 to 256 characters, and no other
  route reads it. Their `202`, for an account with two-step verification, is validated with
  `InspectSignInChallengeInternalResponse` and answered as is, with no cookie.
- `SignInChallengeController` serves `/v1/auth/sign-in/challenge/…` (inspection, the code of the
  app, a backup code, the WebAuthn options and the answer of a key) with the guards of the flows:
  `CsrfGuard`, no session, and the limit per client address. A right answer sets the session
  cookie, and, when it asked for `trustDevice` and identity-service returned `trustedDevice`, the
  device cookie with exactly the attributes of the contract (`SameSite=Strict`,
  `Max-Age=2592000`). The contract clears the device cookie nowhere: identity-service forgets the
  devices and ignores a stale cookie.
- `POST /v1/auth/reauthentication` sends `password`, `code` and `emailCode` as the browser sent them and relays
  `403 auth.reauthentication-required`, `409 auth.two-step-not-enabled`,
  `422 auth.two-step-code-invalid` and `429 auth.two-step-locked` besides the refusals of the
  password.
- `POST /v1/auth/reauthentication/email-code` uses the session returned by introspection and asks
  Identity to send a confirmation code to its verified address. It carries no body. It relays the
  required method and the code throttle, with `Retry-After`, and never retries the request.
- `SsoReauthenticationController` serves the re-authentication at the company SSO with the guards
  of the session routes. `POST /v1/auth/reauthentication/sso` fails closed with
  `503 upstream.unavailable` while `FEDERATED_REAUTHENTICATION_CONTINUATION_URL` is unset, then
  calls `startSsoReauthenticationInternal` for the introspected session (actor `user`, no
  organization). The strict body accepts only the optional `attemptSequence` (an integer from 1 to
  2^53 - 1), refused with `400 request.invalid` before identity-service otherwise. The gateway
  forwards it unchanged in the internal body (`{}` without one) and never compares it: the order
  of the starts is decided by identity-service. It sets the SAML browser binding in
  `__Host-cw_federated_flow` (`SameSite=None`) and clears any previous receipt on success only. It
  relays `403 auth.reauthentication-required` with `details.methods`,
  `409 auth.sso-reauthentication-superseded` (a flow of the session that has not expired was
  started with a higher `attemptSequence`, nothing replaced) and
  `422 auth.sso-reauthentication-failed` (every SAML link failed the membership check, no flow
  created) without setting or clearing a cookie.
- `POST /v1/auth/reauthentication/sso/finish` clears `__Host-cw_federated_receipt` on every
  outcome: a module middleware runs before the guards, and the gateway application covers the
  bodies its shared parser refuses. Without a receipt it answers
  `422 auth.sso-reauthentication-expired` without calling identity-service. Otherwise it sends the
  receipt and the optional `code` and relays `422 auth.sso-reauthentication-expired`,
  `auth.sso-reauthentication-failed` and `auth.two-step-code-invalid`,
  `403 auth.reauthentication-required`, `409 auth.two-step-not-enabled` and
  `429 auth.two-step-locked` (`Retry-After` from `details.lockedUntil`). Both routes answer
  `Cache-Control: private, no-store` on every outcome, set by the gateway application before any
  parser. An internal `503` (`organization.unavailable`, `auth.federated-unavailable`) reaches the
  browser as `503 upstream.unavailable` through the internal HTTP client.
- `DesktopHandoffController` serves the routes of the browser session in the desktop sign-in
  handoff with the guards of the session routes, as the user without an organization, for the
  introspected session: `POST /v1/auth/desktop/handoffs/approvals` (the proof of
  `POST /v1/auth/reauthentication`, with its refusals, attempts and lockouts, recording an approval
  for the challenge and opening no window), its company SSO start and finish under `approvals/sso`
  (the rules of the SSO re-authentication: the start fails closed with `503 upstream.unavailable`
  while `FEDERATED_DESKTOP_APPROVAL_CONTINUATION_URL` is unset, sets the SAML binding and clears a
  previous receipt on success only; the finish clears the receipt on every outcome, through the
  module middleware and the gateway application, which also clears it before the URL-encoded
  parser NestJS adds, for parser errors), and `POST /v1/auth/desktop/handoffs`, which issues a code
  with the approval `approvalId` names. The issue is never retried: a lost answer may hide a code
  stored and an approval consumed. So the client of identity-service keeps
  `503 upstream.unreachable`, which tells the page the approval is unused, only for a connection
  never established (refused, unresolved, unreachable host); any other connection loss, a reset
  while the code was read included, is `503 upstream.failed`, whose outcome is unknown. While
  identity-service does not serve the handoff, its routes answer `404 http.not-found`, which the
  client of identity-service turns into `503 upstream.unavailable` (`session.not-found` stays
  `401 auth.session-expired`).
- `DesktopHandoffRedemptionController` serves `POST /v1/auth/desktop/handoffs/redemption` without
  a session (`security: []`) behind `CsrfGuard` and `DesktopHandoffRedemptionRateLimitGuard` of
  `rate-limit` (10 per minute per client address, `429 rate-limit.exceeded` with `Retry-After`),
  not the 60 per minute of the other routes without a credential: only these two refuse before the
  code reaches identity-service, a malformed body aside. identity-service consumes the code on
  receipt, so the call (actor `anonymous`, with the address and User-Agent of the desktop window,
  whose `CadenwayDesktop/<version>` names the device) is never retried. A `200` sets
  `__Host-cw_session` as a sign-in with `rememberMe` (`Max-Age` up to `session.expiresAt`);
  `422 auth.desktop-handoff-refused` is relayed without a reason. An internal
  `503 organization.unavailable` (the company SSO membership of the issuing session cannot be
  verified) is relayed as it is: of the internal routes of identity-service that can answer it, the
  redemption is the only one whose public operation declares it, so `ClientsModule` gives the
  client of identity-service a second internal HTTP client that relays that code (its own circuit
  breaker), used by the redemption alone. Every other call still answers it
  `503 upstream.unavailable`.
- Every desktop handoff route answers `Cache-Control: private, no-store` on every outcome, set by
  the gateway application before any parser; the module `noStore` never applies to them. The
  gateway application also sets the CORS headers of an allowed origin on the refusals of the shared
  JSON parser, which runs before the regular CORS middleware, so the pages of the web application
  read them.
- Passwords, codes, backup codes, challenge and device tokens, federated bindings and receipts,
  desktop handoff codes and verifiers and WebAuthn answers are never logged.
