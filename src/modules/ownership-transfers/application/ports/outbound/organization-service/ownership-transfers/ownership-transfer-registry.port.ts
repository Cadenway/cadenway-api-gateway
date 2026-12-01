import type { OrganizationServiceDocument } from '../../../../models/organization-service/organization-service-document.model.js';
import type { OwnershipTransferRequest } from '../../../../models/ownership-transfers/ownership-transfer-request.model.js';
import type { PageRequest } from '../../../../models/pages/page-request.model.js';

/**
 * Interface OwnershipTransferRegistry
 *
 * @description
 * Outgoing port of the transfer of ownership: the transfers organization-service keeps. The owner
 * side acts on the organization of the internal token; the side of the proposed owner names the
 * user the introspection returned, across organizations. organization-service decides every rule
 * (the owner from its own members, the recipient, the state of a transfer).
 *
 * Every method rejects with a `ProblemException`: the client error of organization-service with
 * its `code` and `details`, or `503 upstream.*` when it cannot answer, answers outside its
 * contract or has not enabled the route yet (`upstream.unavailable` with a retry delay).
 */
export interface OwnershipTransferRegistry {
  // #region Methods
  /**
   * Method getOwnershipTransfer
   *
   * @description
   * `GET /internal/v1/organization/ownership-transfer`.
   *
   * @returns {Promise<OrganizationServiceDocument>} The pending or expired transfer.
   */
  getOwnershipTransfer(): Promise<OrganizationServiceDocument>;

  /**
   * Method requestOwnershipTransfer
   *
   * @description
   * `POST /internal/v1/organization/ownership-transfer`, with `Idempotency-Key` and `If-Match`
   * relayed unchanged.
   *
   * @param {OwnershipTransferRequest} request - The proposed member, the key and the version.
   * @returns {Promise<OrganizationServiceDocument>} The pending transfer.
   */
  requestOwnershipTransfer(request: OwnershipTransferRequest): Promise<OrganizationServiceDocument>;

  /**
   * Method cancelOwnershipTransfer
   *
   * @description
   * `DELETE /internal/v1/organization/ownership-transfer`.
   *
   * @returns {Promise<void>} Resolves once no transfer is pending.
   */
  cancelOwnershipTransfer(): Promise<void>;

  /**
   * Method listReceivedOwnershipTransfers
   *
   * @description
   * `GET /internal/v1/users/{userId}/ownership-transfers`.
   *
   * @param {string} userId - Id of the account of the session.
   * @param {PageRequest} page - Cursor and page size.
   * @returns {Promise<OrganizationServiceDocument>} One page of transfers proposed to the caller.
   */
  listReceivedOwnershipTransfers(
    userId: string,
    page: PageRequest,
  ): Promise<OrganizationServiceDocument>;

  /**
   * Method acceptOwnershipTransfer
   *
   * @description
   * `POST /internal/v1/users/{userId}/ownership-transfers/{transferId}/accept`.
   *
   * @param {string} userId - Id of the account of the session.
   * @param {string} transferId - Id of the transfer.
   * @returns {Promise<OrganizationServiceDocument>} The accepted transfer.
   */
  acceptOwnershipTransfer(userId: string, transferId: string): Promise<OrganizationServiceDocument>;

  /**
   * Method declineOwnershipTransfer
   *
   * @description
   * `POST /internal/v1/users/{userId}/ownership-transfers/{transferId}/decline`.
   *
   * @param {string} userId - Id of the account of the session.
   * @param {string} transferId - Id of the transfer.
   * @returns {Promise<void>} Resolves once the transfer is declined.
   */
  declineOwnershipTransfer(userId: string, transferId: string): Promise<void>;
  // #endregion
}
