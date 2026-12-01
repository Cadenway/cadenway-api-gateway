import type { AccountStatusMessage } from '../../../../models/status-messages/account-status-message.model.js';

/**
 * Interface AccountStatusMessages
 *
 * @description
 * Outgoing port of the member reads: the status messages of identity-service
 * (`POST /internal/v1/status-messages/lookup`), called as the user of the current organization
 * context, with its organization.
 *
 * identity-service does not decide who may see a message: the caller passes only the accounts of
 * the members organization-service has just answered for the same context, never an account from
 * another source.
 *
 * Rejects with a `ProblemException` carrying `details.service: identity-service`: a client error of
 * identity-service, or `503 upstream.*` when it cannot answer or answers outside its contract.
 */
export interface AccountStatusMessages {
  // #region Methods
  /**
   * Method lookup
   *
   * @description
   * Reads the current status message and its version of each account identity-service knows; an
   * unknown or deleted account is omitted, and the order is unspecified.
   *
   * @param {readonly string[]} userIds - Accounts of the members of one organization-service
   * answer, 100 at most, at least one.
   * @returns {Promise<readonly AccountStatusMessage[]>} The messages of the known accounts.
   */
  lookup(userIds: readonly string[]): Promise<readonly AccountStatusMessage[]>;
  // #endregion
}
