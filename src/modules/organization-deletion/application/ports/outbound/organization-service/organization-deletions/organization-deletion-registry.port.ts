import type { OrganizationDeletionRequest } from '../../../../models/deletions/organization-deletion-request.model.js';
import type { OrganizationMemberCounts } from '../../../../models/impact/organization-member-counts.model.js';
import type { OrganizationServiceDocument } from '../../../../models/organization-service/organization-service-document.model.js';
import type { PageRequest } from '../../../../models/pages/page-request.model.js';

/**
 * Interface OrganizationDeletionRegistry
 *
 * @description
 * Outgoing port of the deletions organization-service keeps. The scheduling and the impact act on
 * the organization of the internal token; the owner's list and the cancellation name the user the
 * introspection returned, across organizations. organization-service decides every rule (the
 * owner from its own members, the confirmation, the replay of a key, the state of a deletion).
 *
 * Every method rejects with a `ProblemException`: the client error of organization-service with
 * its `code` and `details`, or `503 upstream.*` when it cannot answer, answers outside its
 * contract or has not enabled the route yet (`upstream.unavailable` with a retry delay).
 */
export interface OrganizationDeletionRegistry {
  // #region Methods
  /**
   * Method countMembers
   *
   * @description
   * `GET /internal/v1/organization/deletion-impact`: owner only, checked first.
   *
   * @returns {Promise<OrganizationMemberCounts>} The members and guests who lose access.
   */
  countMembers(): Promise<OrganizationMemberCounts>;

  /**
   * Method scheduleDeletion
   *
   * @description
   * `POST /internal/v1/organization/deletion`, with `Idempotency-Key` and `If-Match` relayed
   * unchanged. Sent once.
   *
   * @param {OrganizationDeletionRequest} request - The confirmation, the key and the version.
   * @returns {Promise<OrganizationServiceDocument>} The scheduled deletion.
   */
  scheduleDeletion(request: OrganizationDeletionRequest): Promise<OrganizationServiceDocument>;

  /**
   * Method listOwnedDeletions
   *
   * @description
   * `GET /internal/v1/users/{userId}/organization-deletions`.
   *
   * @param {string} userId - Id of the account of the session.
   * @param {PageRequest} page - Cursor and page size.
   * @returns {Promise<OrganizationServiceDocument>} One page of pending deletions.
   */
  listOwnedDeletions(userId: string, page: PageRequest): Promise<OrganizationServiceDocument>;

  /**
   * Method cancelDeletion
   *
   * @description
   * `POST /internal/v1/users/{userId}/organization-deletions/{deletionId}/cancellation`. Sent
   * once.
   *
   * @param {string} userId - Id of the account of the session.
   * @param {string} deletionId - Id of the deletion.
   * @returns {Promise<void>} Resolves once the deletion is cancelled.
   */
  cancelDeletion(userId: string, deletionId: string): Promise<void>;
  // #endregion
}
