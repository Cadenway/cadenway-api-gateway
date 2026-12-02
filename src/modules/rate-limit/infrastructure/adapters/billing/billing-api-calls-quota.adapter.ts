import { ProblemException } from '@cadenway/nest-common';
import { Logger } from '@nestjs/common';

import type { BillingServiceClient } from '../../../../../clients/billing-service.client.js';
import type { ApiCallsQuotaStatus } from '../../../application/models/requests/api-calls-quota-status.model.js';
import type { ApiCallsQuota } from '../../../application/ports/outbound/quotas/api-calls/api-calls-quota.port.js';

/**
 * Interface ApiCallsQuotaCachePolicy
 *
 * @description
 * How long `BillingApiCallsQuota` keeps what Billing answered, and for how many organizations.
 */
export interface ApiCallsQuotaCachePolicy {
  // #region Properties
  /**
   * Property statusTtlMs
   *
   * @description
   * Longest time a status is kept, in milliseconds: at most the `max-age` of the contract (60 s).
   * A status is never kept past the end of the month it describes.
   *
   * @type {number}
   * @readonly
   */
  readonly statusTtlMs: number;

  /**
   * Property failureTtlMs
   *
   * @description
   * Time an organization whose status could not be read is admitted without asking Billing again,
   * in milliseconds, so an outage does not cost one Billing call per request.
   *
   * @type {number}
   * @readonly
   */
  readonly failureTtlMs: number;

  /**
   * Property maxOrganizations
   *
   * @description
   * Organizations kept at most; past it, the least recently stored one is dropped.
   *
   * @type {number}
   * @readonly
   */
  readonly maxOrganizations: number;
  // #endregion
}

/**
 * Constant API_CALLS_QUOTA_CACHE_POLICY
 *
 * @description
 * A status is kept 60 seconds, the `max-age` that `getBillingQuotaStatusInternal` declares and
 * the Billing client requires; an unanswered read 10 seconds, the half-open delay of the circuit
 * breaker of `@cadenway/nest-common`; 10,000 organizations at most, about 2 MB.
 *
 * @type {ApiCallsQuotaCachePolicy}
 */
export const API_CALLS_QUOTA_CACHE_POLICY: ApiCallsQuotaCachePolicy = Object.freeze({
  statusTtlMs: 60_000,
  failureTtlMs: 10_000,
  maxOrganizations: 10_000,
});

/** A kept answer: the status, or `null` for a read that failed, and when it stops being used. */
interface CachedStatus {
  // #region Properties
  /** The status, `null` when Billing could not say. */
  readonly status: ApiCallsQuotaStatus | null;

  /** When the entry stops being used, in milliseconds since the Unix epoch. */
  readonly expiresAt: number;
  // #endregion
}

/**
 * Class BillingApiCallsQuota
 *
 * @description
 * Reads the monthly API call allowance status of an organization from Billing
 * (`getBillingQuotaStatusInternal`, as the actor `system` of the gateway) and keeps it in the
 * memory of the instance, per organization: for 60 seconds at most and never past `period.end`,
 * so the first request of a new month reads it again. Concurrent requests of an organization whose
 * status is not kept share one Billing call.
 *
 * Billing failing in any way (`503 billing.unavailable`, a timeout, an open circuit, a route the
 * serving release does not serve, an answer outside the contract) yields `null`, so the request is
 * admitted (fail open), and that answer is kept 10 seconds. A `warn` line, without any
 * organization, token or user, says once per outage that the allowance is not enforced; a line
 * says when Billing answers again.
 */
export class BillingApiCallsQuota implements ApiCallsQuota {
  // #region Properties
  /**
   * Property billing
   *
   * @description
   * Reads the status from Billing.
   *
   * @type {Pick<BillingServiceClient, 'getQuotaStatus'>}
   * @readonly
   */
  private readonly billing: Pick<BillingServiceClient, 'getQuotaStatus'>;

  /**
   * Property policy
   *
   * @description
   * Lifetimes and bound of the kept answers.
   *
   * @type {ApiCallsQuotaCachePolicy}
   * @readonly
   */
  private readonly policy: ApiCallsQuotaCachePolicy;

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

  /**
   * Property entries
   *
   * @description
   * The kept answers by organization, oldest stored first.
   *
   * @type {Map<string, CachedStatus>}
   * @readonly
   */
  private readonly entries: Map<string, CachedStatus> = new Map<string, CachedStatus>();

  /**
   * Property pending
   *
   * @description
   * The Billing reads in flight by organization, shared by the concurrent requests.
   *
   * @type {Map<string, Promise<ApiCallsQuotaStatus | null>>}
   * @readonly
   */
  private readonly pending: Map<string, Promise<ApiCallsQuotaStatus | null>> = new Map<
    string,
    Promise<ApiCallsQuotaStatus | null>
  >();

  /**
   * Property logger
   *
   * @description
   * Logger of the outages.
   *
   * @type {Logger}
   * @readonly
   */
  private readonly logger: Logger = new Logger('RateLimit');

  /**
   * Property unavailable
   *
   * @description
   * `true` from the first failed read until a read succeeds, so an outage is logged once.
   *
   * @type {boolean}
   */
  private unavailable: boolean = false;
  // #endregion

  // #region Constructor
  /**
   * Constructor
   *
   * @description
   * Binds the Billing client, the cache policy and the clock.
   *
   * @param {Pick<BillingServiceClient, 'getQuotaStatus'>} billing - Reads the status from Billing.
   * @param {ApiCallsQuotaCachePolicy} policy - Lifetimes and bound of the kept answers.
   * @param {() => number} now - The current time in milliseconds; `Date.now` by default.
   * @constructor
   */
  public constructor(
    billing: Pick<BillingServiceClient, 'getQuotaStatus'>,
    policy: ApiCallsQuotaCachePolicy = API_CALLS_QUOTA_CACHE_POLICY,
    now: () => number = Date.now,
  ) {
    this.billing = billing;
    this.policy = policy;
    this.now = now;
  }
  // #endregion

  // #region Methods
  /**
   * Method read
   *
   * @description
   * Answers the kept status of the organization while it is fresh; otherwise joins the read in
   * flight for it, or starts one. Never throws.
   *
   * @param {string} organizationId - Organization of the verified personal API token.
   * @returns {Promise<ApiCallsQuotaStatus | null>} The status, or `null` when Billing cannot say.
   */
  public read(organizationId: string): Promise<ApiCallsQuotaStatus | null> {
    const entry: CachedStatus | undefined = this.entries.get(organizationId);
    if (entry !== undefined && entry.expiresAt > this.now()) return Promise.resolve(entry.status);
    const inFlight: Promise<ApiCallsQuotaStatus | null> | undefined =
      this.pending.get(organizationId);
    if (inFlight !== undefined) return inFlight;
    const loading: Promise<ApiCallsQuotaStatus | null> = this.load(organizationId).finally(() => {
      this.pending.delete(organizationId);
    });
    this.pending.set(organizationId, loading);
    return loading;
  }

  /**
   * Method load
   *
   * @description
   * Reads the status from Billing and keeps the answer, a failure included.
   *
   * @param {string} organizationId - Organization to read.
   * @returns {Promise<ApiCallsQuotaStatus | null>} The status, or `null` on any failure.
   */
  private async load(organizationId: string): Promise<ApiCallsQuotaStatus | null> {
    try {
      const answer = await this.billing.getQuotaStatus(organizationId);
      const status: ApiCallsQuotaStatus = {
        exceeded: answer.apiCalls.exceeded,
        periodEndsAt: Date.parse(answer.period.end),
      };
      this.recovered();
      this.keep(
        organizationId,
        status,
        Math.min(this.now() + this.policy.statusTtlMs, status.periodEndsAt),
      );
      return status;
    } catch (failure: unknown) {
      this.failed(failure);
      this.keep(organizationId, null, this.now() + this.policy.failureTtlMs);
      return null;
    }
  }

  /**
   * Method keep
   *
   * @description
   * Stores an answer as the most recent one and drops the oldest past the bound.
   *
   * @param {string} organizationId - Organization of the answer.
   * @param {ApiCallsQuotaStatus | null} status - The status, `null` for a failed read.
   * @param {number} expiresAt - When the answer stops being used.
   */
  private keep(
    organizationId: string,
    status: ApiCallsQuotaStatus | null,
    expiresAt: number,
  ): void {
    this.entries.delete(organizationId);
    this.entries.set(organizationId, { status, expiresAt });
    if (this.entries.size > this.policy.maxOrganizations) {
      const oldest: string | undefined = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
  }

  /**
   * Method failed
   *
   * @description
   * Logs the first failed read of an outage, with the problem code or the error name only.
   *
   * @param {unknown} failure - Why the read failed.
   */
  private failed(failure: unknown): void {
    if (this.unavailable) return;
    this.unavailable = true;
    const reason: string =
      failure instanceof ProblemException
        ? failure.problem.code
        : failure instanceof Error
          ? failure.name
          : 'unknown error';
    this.logger.warn(
      { reason },
      'api call allowance not enforced, billing quota status unavailable',
    );
  }

  /**
   * Method recovered
   *
   * @description
   * Logs the first successful read after an outage.
   */
  private recovered(): void {
    if (!this.unavailable) return;
    this.unavailable = false;
    this.logger.log('api call allowance enforced again, billing quota status available');
  }
  // #endregion
}
