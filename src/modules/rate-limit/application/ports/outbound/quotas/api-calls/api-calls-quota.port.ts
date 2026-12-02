import type { ApiCallsQuotaStatus } from '../../../../models/requests/api-calls-quota-status.model.js';

/**
 * Interface ApiCallsQuota
 *
 * @description
 * Outgoing port of the rate limit towards the monthly API call allowance that Billing decides:
 * reads whether an organization has used it up. An implementation may keep a status for a while,
 * and never throws: a status it cannot obtain is `null`, and the request is then admitted.
 */
export interface ApiCallsQuota {
  // #region Methods
  /**
   * Method read
   *
   * @description
   * Reads the status of the organization.
   *
   * @param {string} organizationId - Organization of the verified personal API token.
   * @returns {Promise<ApiCallsQuotaStatus | null>} The status, or `null` when Billing cannot say.
   */
  read(organizationId: string): Promise<ApiCallsQuotaStatus | null>;
  // #endregion
}
