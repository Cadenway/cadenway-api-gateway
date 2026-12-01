import { ListBillingPlansResponse } from '@cadenway/contracts/validators/public/billing';
import { Controller, Get, Inject, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import type { z } from 'zod';

import { conformBody } from '../../../../../../problems/upstream-answer.js';
import { relayUpstream } from '../../../../../../problems/upstream-problem.js';
import { CredentialGuard } from '../../../../../auth/public/credential/credential-guard.js';
import { RateLimitGuard } from '../../../../../rate-limit/public/requests/rate-limit-guard.js';
import { ListPlans } from '../../../../application/use-cases/queries/billing/list-plans/list-plans.use-case.js';
import { SubscriptionQueryPipe } from '../../validation/billing/subscription-query.validation.js';

/** The catalog holds no organization data: the browser may keep it, shared caches may not. */
const CATALOG_CACHE = 'private, max-age=300';

/**
 * The plan catalog of Organisation › Facturation (`listBillingPlans`). Any signed-in session can
 * read it: it needs no selected organization and no role, and a personal API token answers
 * `403 auth.api-token-not-accepted`. Errors stay `private, no-store`.
 */
@Controller('v1/billing')
@UseGuards(CredentialGuard, RateLimitGuard)
export class PlansController {
  // #region Constructor
  /** Binds the catalog query. */
  public constructor(@Inject(ListPlans) private readonly plans: ListPlans) {}
  // #endregion

  // #region Methods
  /** Returns the validated catalog, cacheable by the browser for five minutes. */
  @Get('plans')
  @CredentialGuard.requires({
    operationId: 'listBillingPlans',
    security: [{ sessionCookie: [] }],
    organization: false,
  })
  public async listPlans(
    @Query(new SubscriptionQueryPipe()) _query: object,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof ListBillingPlansResponse>> {
    const result = conformBody(
      'billing-service',
      'listBillingPlans',
      ListBillingPlansResponse,
      await relayUpstream(response, {}, () => this.plans.execute()),
    );
    response.setHeader('Cache-Control', CATALOG_CACHE);
    return result;
  }
  // #endregion
}
