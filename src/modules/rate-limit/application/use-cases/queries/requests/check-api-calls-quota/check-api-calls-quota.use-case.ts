import type { ApiCallsQuotaStatus } from '../../../../models/requests/api-calls-quota-status.model.js';
import type { RequestAllowance } from '../../../../models/requests/request-allowance.model.js';
import type { ApiCallsQuota } from '../../../../ports/outbound/quotas/api-calls/api-calls-quota.port.js';
import type { CheckApiCallsQuotaInput } from './check-api-calls-quota.input.js';

/**
 * Constant ADMITTED
 *
 * @description
 * The answer for a request the monthly allowance does not refuse.
 *
 * @type {RequestAllowance}
 */
const ADMITTED: RequestAllowance = Object.freeze({ allowed: true, retryAfterSeconds: 0 });

/**
 * Class CheckApiCallsQuota
 *
 * @description
 * Applies the monthly API call allowance of an organization, as Billing decides it
 * (`getBillingQuotaStatusInternal`), to a request of a personal API token the per-minute rate
 * limit admitted. The request is refused while Billing reports `apiCalls.exceeded` for a month
 * that has not ended, with the whole seconds until the end of that month, at least 1, computed at
 * the time of the refusal. It is admitted when enforcement is off (no quota port), when Billing
 * cannot say (fail open), and when the reported month has already ended. It counts nothing:
 * the caller meters only the requests it admits.
 */
export class CheckApiCallsQuota {
  // #region Properties
  /**
   * Property quota
   *
   * @description
   * The allowance statuses, or `null` while `API_CALLS_QUOTA_ENFORCED` is off.
   *
   * @type {ApiCallsQuota | null}
   * @readonly
   */
  private readonly quota: ApiCallsQuota | null;

  /**
   * Property now
   *
   * @description
   * The current time, in milliseconds since the Unix epoch.
   *
   * @type {() => number}
   * @readonly
   */
  private readonly now: () => number;
  // #endregion

  // #region Constructor
  /**
   * Constructor
   *
   * @description
   * Binds the quota port and the clock.
   *
   * @param {ApiCallsQuota | null} quota - The allowance statuses, `null` when enforcement is off.
   * @param {() => number} now - The current time in milliseconds; `Date.now` by default.
   * @constructor
   */
  public constructor(quota: ApiCallsQuota | null, now: () => number = Date.now) {
    this.quota = quota;
    this.now = now;
  }
  // #endregion

  // #region Methods
  /**
   * Method execute
   *
   * @description
   * Checks the allowance of the organization of the request. Never throws.
   *
   * @param {CheckApiCallsQuotaInput} input - Organization of the verified personal API token.
   * @returns {Promise<RequestAllowance>} Whether the request may continue and, when refused, the
   * `Retry-After` in whole seconds.
   */
  public async execute(input: CheckApiCallsQuotaInput): Promise<RequestAllowance> {
    if (this.quota === null) return ADMITTED;
    const status: ApiCallsQuotaStatus | null = await this.quota.read(input.organizationId);
    if (status?.exceeded !== true) return ADMITTED;
    const remainingMs: number = status.periodEndsAt - this.now();
    if (remainingMs <= 0) return ADMITTED;
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)) };
  }
  // #endregion
}
