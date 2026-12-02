/**
 * Interface ApiCallsQuotaStatus
 *
 * @description
 * Whether an organization has used up its monthly API call allowance, as Billing last reported it
 * (`apiCalls` and `period` of `getBillingQuotaStatusInternal`).
 */
export interface ApiCallsQuotaStatus {
  // #region Properties
  /**
   * Property exceeded
   *
   * @description
   * `true` when the allowance is `limited` and the calls of the month have reached it.
   *
   * @type {boolean}
   * @readonly
   */
  readonly exceeded: boolean;

  /**
   * Property periodEndsAt
   *
   * @description
   * End of the UTC calendar month the status describes, excluded: midnight UTC on the first day of
   * the next month, in milliseconds since the Unix epoch.
   *
   * @type {number}
   * @readonly
   */
  readonly periodEndsAt: number;
  // #endregion
}
