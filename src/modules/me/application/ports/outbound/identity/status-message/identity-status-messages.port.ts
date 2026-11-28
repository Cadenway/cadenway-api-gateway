import type { CurrentStatusMessage } from '../../../../models/status-message/current-status-message.model.js';
import type { StatusMessageChoice } from '../../../../models/status-message/status-message-choice.model.js';
import type { StatusMessageCleared } from '../../../../models/status-message/status-message-cleared.model.js';

/**
 * Interface IdentityStatusMessages
 *
 * @description
 * Outgoing port of the routes of `/v1/me/status-message`: the status messages of identity-service.
 * Implemented by the identity-service client of `src/clients/`, which signs the call as the user
 * of the current organization context and relays `If-Match` unchanged.
 *
 * Every method rejects with a `ProblemException`: a client error of identity-service with its
 * `code` and `details` (`404 user.not-found` when the account is not readable), or
 * `503 upstream.*` when identity-service cannot answer or answers outside its contract.
 */
export interface IdentityStatusMessages {
  // #region Methods
  /**
   * Method getStatusMessage
   *
   * @description
   * `GET /internal/v1/users/{userId}/status-message`. A user reads its own message only.
   *
   * @param {string} userId - Id of the account, as the introspection returned it.
   * @returns {Promise<CurrentStatusMessage>} The current message and its version.
   * @throws {ProblemException} `404 user.not-found`, or `503 upstream.*`.
   */
  getStatusMessage(userId: string): Promise<CurrentStatusMessage>;

  /**
   * Method setStatusMessage
   *
   * @description
   * `PUT /internal/v1/users/{userId}/status-message`, with the `If-Match` of the public request.
   *
   * @param {string} userId - Id of the account, as the introspection returned it.
   * @param {StatusMessageChoice} message - The whole message.
   * @param {string | undefined} ifMatch - `If-Match` of the public request.
   * @returns {Promise<CurrentStatusMessage>} The stored message and its version.
   * @throws {ProblemException} `400 request.invalid`, `404 user.not-found`,
   * `412 request.version-mismatch`, or `503 upstream.*`.
   */
  setStatusMessage(
    userId: string,
    message: StatusMessageChoice,
    ifMatch: string | undefined,
  ): Promise<CurrentStatusMessage>;

  /**
   * Method clearStatusMessage
   *
   * @description
   * `DELETE /internal/v1/users/{userId}/status-message`, with the `If-Match` of the public
   * request.
   *
   * @param {string} userId - Id of the account, as the introspection returned it.
   * @param {string | undefined} ifMatch - `If-Match` of the public request.
   * @returns {Promise<StatusMessageCleared>} The `ETag` of the version after the clear.
   * @throws {ProblemException} `400 request.invalid`, `404 user.not-found`,
   * `412 request.version-mismatch`, or `503 upstream.*`.
   */
  clearStatusMessage(userId: string, ifMatch: string | undefined): Promise<StatusMessageCleared>;
  // #endregion
}
