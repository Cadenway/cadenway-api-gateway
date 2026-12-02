/**
 * Interface RecentAuthentications
 *
 * @description
 * Outgoing port of the recent authentication of a session, which identity-service keeps.
 */
export interface RecentAuthentications {
  // #region Methods
  /**
   * Method requireRecentAuthentication
   *
   * @description
   * `GET /internal/v1/sessions/{sessionId}/recent-authentication`: resolves when the person of the
   * session proved who they are in the last 10 minutes, without opening or extending the window.
   * Rejects with `403 auth.reauthentication-required` (`details.methods`) otherwise,
   * `404 session.not-found` for a session that ended, or `503 upstream.*`.
   *
   * @param {string} sessionId - Id of the session of the request.
   * @returns {Promise<void>} Resolves when the session authenticated recently.
   */
  requireRecentAuthentication(sessionId: string): Promise<void>;
  // #endregion
}
