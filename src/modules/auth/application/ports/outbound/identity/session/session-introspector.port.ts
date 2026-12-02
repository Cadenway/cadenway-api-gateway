import type { VerifiedSession } from '../../../../models/session/verified-session.model.js';

/**
 * Interface SessionIntrospector
 *
 * @description
 * Outgoing port of `SessionGuard`: asks identity-service whether the token of a session cookie is
 * active. Implemented by the identity-service client of `src/clients/` with
 * `POST /internal/v1/tokens/introspect`, as the actor `system`.
 */
export interface SessionIntrospector {
  // #region Methods
  /**
   * Method introspect
   *
   * @description
   * Introspects a session token, on every call: the answer is never cached, so a revoked session
   * stops at the next request. An active answer counts as activity of the session at
   * identity-service; with `recordActivity`, it also records the activity of the membership in
   * the organization of the answer, for the last activity of the member list.
   *
   * @param {string} token - Value of the session cookie, 1 to 256 characters. A secret, never
   * logged.
   * @param {boolean} recordActivity - `true` on a member activity request only.
   * @returns {Promise<VerifiedSession | null>} The session when the token is an active session
   * token, `null` when it is unknown, expired, revoked, malformed or not a session token.
   * @throws {ProblemException} 503 `upstream.*` when identity-service cannot answer.
   */
  introspect(token: string, recordActivity: boolean): Promise<VerifiedSession | null>;
  // #endregion
}
