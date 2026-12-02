/**
 * Interface ApiUsageRecord
 *
 * @description
 * The calls of one personal API token during one closed window, as published in
 * `api-usage.recorded.v1`. The window is the half-open interval `[windowStart, windowEnd)`, at
 * most one minute long and inside one UTC calendar month. Every instant is an ISO 8601 UTC string
 * with milliseconds. The record carries no personal data: two ids and a count.
 */
export interface ApiUsageRecord {
  // #region Properties
  /**
   * Property id
   *
   * @description
   * Event id (a UUID), drawn once when the window closes and reused on every retry: it is also
   * the JetStream message id, so a retry is never stored twice.
   *
   * @type {string}
   * @readonly
   */
  readonly id: string;

  /**
   * Property occurredAt
   *
   * @description
   * When the instance closed the window, at or after `windowEnd`.
   *
   * @type {string}
   * @readonly
   */
  readonly occurredAt: string;

  /**
   * Property organizationId
   *
   * @description
   * Organization of the token, whose monthly allowance the calls use.
   *
   * @type {string}
   * @readonly
   */
  readonly organizationId: string;

  /**
   * Property apiTokenId
   *
   * @description
   * Id of the personal API token, never its secret.
   *
   * @type {string}
   * @readonly
   */
  readonly apiTokenId: string;

  /**
   * Property windowStart
   *
   * @description
   * Instant of the first call of the window, included.
   *
   * @type {string}
   * @readonly
   */
  readonly windowStart: string;

  /**
   * Property windowEnd
   *
   * @description
   * End of the window, excluded: after `windowStart`, at most one minute after it, and no later
   * than the first instant of the next UTC month.
   *
   * @type {string}
   * @readonly
   */
  readonly windowEnd: string;

  /**
   * Property calls
   *
   * @description
   * Calls counted in the window, at least 1.
   *
   * @type {number}
   * @readonly
   */
  readonly calls: number;
  // #endregion
}
