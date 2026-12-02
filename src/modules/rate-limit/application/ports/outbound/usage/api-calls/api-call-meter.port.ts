/**
 * Interface ApiCallMeter
 *
 * @description
 * Outgoing port of the rate limit towards the monthly API allowance: counts a request of a
 * personal API token that the per-minute rate limit admitted. Implemented by the `api-usage`
 * capability, which keeps the count in memory and publishes it; counting never waits for the
 * broker and never fails the request.
 */
export interface ApiCallMeter {
  // #region Methods
  /**
   * Method count
   *
   * @description
   * Counts one admitted call of a token.
   *
   * @param {string} organizationId - Organization the token was created in.
   * @param {string} apiTokenId - Id of the token, never its secret.
   */
  count(organizationId: string, apiTokenId: string): void;
  // #endregion
}
