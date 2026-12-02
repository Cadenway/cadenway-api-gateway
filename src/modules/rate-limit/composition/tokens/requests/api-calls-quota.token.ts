/**
 * Constant API_CALLS_QUOTA
 *
 * @description
 * Injection token of the `ApiCallsQuota` port, bound to Billing, or to `null` while
 * `API_CALLS_QUOTA_ENFORCED` is off.
 *
 * @type {unique symbol}
 */
export const API_CALLS_QUOTA: unique symbol = Symbol('ApiCallsQuota');
