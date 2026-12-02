import type { OrganizationContentCounts } from '../../../../models/impact/organization-content-counts.model.js';

/**
 * Interface OrganizationContent
 *
 * @description
 * Outgoing port of the spaces and tasks of the current organization, which task-service counts
 * (`GET /internal/v1/organizations/current/counts`, owner only).
 */
export interface OrganizationContent {
  // #region Methods
  /**
   * Method countContent
   *
   * @description
   * Counts the spaces and tasks the deletion removes, while the aggregate still waits.
   *
   * @param {AbortSignal} signal - Cancels the read when the aggregate stops waiting.
   * @returns {Promise<OrganizationContentCounts>} The counts.
   */
  countContent(signal: AbortSignal): Promise<OrganizationContentCounts>;
  // #endregion
}
