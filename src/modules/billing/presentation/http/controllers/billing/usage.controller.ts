import { GetBillingUsageResponse } from '@cadenway/contracts/validators/public/billing';
import { Controller, Get, Inject, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import type { z } from 'zod';

import { conformBody } from '../../../../../../problems/upstream-answer.js';
import {
  relayUpstream,
  type AcceptedProblems,
} from '../../../../../../problems/upstream-problem.js';
import { CredentialGuard } from '../../../../../auth/public/credential/credential-guard.js';
import { RateLimitGuard } from '../../../../../rate-limit/public/requests/rate-limit-guard.js';
import { GetUsage } from '../../../../application/use-cases/queries/billing/get-usage/get-usage.use-case.js';
import { SubscriptionQueryPipe } from '../../validation/billing/subscription-query.validation.js';

/** The owner check: a former owner or member, or a membership that is gone. */
const OWNER_PROBLEMS: AcceptedProblems = {
  403: ['organization.role-forbidden'],
  404: ['organization.not-found'],
};

/**
 * The monthly API call and automation run counters of Organisation › Facturation
 * (`getBillingUsage` of `openapi/public/billing.yaml`).
 *
 * Session only, on the selected organization (`If-Organization-Match` checked first). Every
 * request confirms the active owner with Organization before Billing is called; the read keeps
 * the one retry of the internal HTTP client. Billing failures leave as `503` without upstream
 * details, and a Billing release that does not serve the route yet answers
 * `503 upstream.unavailable` with `Retry-After`. Every answer carries
 * `Cache-Control: private, no-store`.
 */
@Controller('v1/billing')
@UseGuards(CredentialGuard, RateLimitGuard)
export class UsageController {
  // #region Constructor
  /** Binds the owner-authorized usage query. */
  public constructor(@Inject(GetUsage) private readonly usage: GetUsage) {}
  // #endregion

  // #region Methods
  /** Returns the validated counters of the current UTC calendar month. */
  @Get('usage')
  @CredentialGuard.requires({
    operationId: 'getBillingUsage',
    security: [{ sessionCookie: [] }],
    organization: true,
    organizationPrecondition: true,
  })
  public async getUsage(
    @Query(new SubscriptionQueryPipe()) _query: object,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof GetBillingUsageResponse>> {
    const answer = await relayUpstream(response, OWNER_PROBLEMS, () => this.usage.execute());
    const body = conformBody('billing-service', 'getBillingUsage', GetBillingUsageResponse, answer);
    response.setHeader('Cache-Control', 'private, no-store');
    return body;
  }
  // #endregion
}
