import {
  ListBillingInvoicesQueryParams,
  ListBillingInvoicesResponse,
  OpenBillingPortalBody,
  OpenBillingPortalResponse,
  StartBillingCheckoutBody,
  StartBillingCheckoutHeader,
  StartBillingCheckoutResponse,
  SubmitBillingSalesRequestBody,
  SubmitBillingSalesRequestHeader,
  SubmitBillingSalesRequestResponse,
} from '@cadenway/contracts/validators/public/billing';
import { ZodValidationPipe } from '@cadenway/nest-common';
import {
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { z } from 'zod';

import { conformBody } from '../../../../../../problems/upstream-answer.js';
import { relayProblems, relayUpstream } from '../../../../../../problems/upstream-problem.js';
import { RequiredBody } from '../../../../../../presentation/http/mappers/request-body.mapper.js';
import { CredentialGuard } from '../../../../../auth/public/credential/credential-guard.js';
import { RateLimitGuard } from '../../../../../rate-limit/public/requests/rate-limit-guard.js';
import { OpenPortal } from '../../../../application/use-cases/commands/billing/open-portal/open-portal.use-case.js';
import { StartCheckout } from '../../../../application/use-cases/commands/billing/start-checkout/start-checkout.use-case.js';
import { SubmitSalesRequest } from '../../../../application/use-cases/commands/billing/submit-sales-request/submit-sales-request.use-case.js';
import { ListInvoices } from '../../../../application/use-cases/queries/billing/list-invoices/list-invoices.use-case.js';
import { singleHeader } from '../../validation/billing/single-header.validation.js';
import { SubscriptionQueryPipe } from '../../validation/billing/subscription-query.validation.js';

const INVOICES_QUERY = ListBillingInvoicesQueryParams.strict();

/**
 * Public Checkout, Billing Portal, sales request and invoice operations for the current
 * organization owner. Every request confirms the active owner with Organization before Billing is
 * called. Checkout and the sales request require `Idempotency-Key`, relayed unchanged; no write
 * is retried by the gateway, and a portal call creates a new session each time.
 */
@Controller('v1/billing')
@UseGuards(CredentialGuard, RateLimitGuard)
export class PaymentsController {
  // #region Constructor
  /** Binds both owner-authorized operations. */
  public constructor(
    @Inject(StartCheckout) private readonly checkout: StartCheckout,
    @Inject(ListInvoices) private readonly invoices: ListInvoices,
    @Inject(OpenPortal) private readonly portal: OpenPortal,
    @Inject(SubmitSalesRequest) private readonly salesRequest: SubmitSalesRequest,
  ) {}
  // #endregion

  // #region Methods
  /** Returns the hosted checkout URL for an idempotent request. */
  @Post('checkout')
  @HttpCode(200)
  @CredentialGuard.requires({
    operationId: 'startBillingCheckout',
    security: [{ sessionCookie: [] }],
    organization: true,
    organizationPrecondition: true,
  })
  public async startCheckout(
    @Query(new SubscriptionQueryPipe()) _query: object,
    @RequiredBody(StartBillingCheckoutBody) body: z.output<typeof StartBillingCheckoutBody>,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof StartBillingCheckoutResponse>> {
    const key = singleHeader(
      request,
      'Idempotency-Key',
      StartBillingCheckoutHeader.shape['Idempotency-Key'],
    );
    const result = conformBody(
      'billing-service',
      'startBillingCheckout',
      StartBillingCheckoutResponse,
      await relayProblems(
        {
          403: ['organization.role-forbidden'],
          404: ['organization.not-found'],
          409: [
            'billing.subscription-active',
            'billing.checkout-in-progress',
            'billing.price-unavailable',
            'idempotency.request-in-progress',
          ],
          422: ['idempotency.key-reused'],
        },
        () => this.checkout.execute(body, key),
        [403, 404, 409, 422, 503],
      ),
    );
    response.setHeader('Cache-Control', 'private, no-store');
    return result;
  }

  /** Returns a validated page of invoices. */
  @Get('invoices')
  @CredentialGuard.requires({
    operationId: 'listBillingInvoices',
    security: [{ sessionCookie: [] }],
    organization: true,
    organizationPrecondition: true,
  })
  public async listInvoices(
    @Query(new ZodValidationPipe(INVOICES_QUERY)) query: z.output<typeof INVOICES_QUERY>,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof ListBillingInvoicesResponse>> {
    const result = conformBody(
      'billing-service',
      'listBillingInvoices',
      ListBillingInvoicesResponse,
      await relayProblems(
        {
          400: ['billing.invalid-cursor'],
          403: ['organization.role-forbidden'],
          404: ['organization.not-found'],
        },
        () => this.invoices.execute(query),
        [400, 403, 404, 503],
      ),
    );
    response.setHeader('Cache-Control', 'private, no-store');
    return result;
  }

  /** Returns the URL of a new Stripe Billing Portal session; the call is never retried. */
  @Post('portal')
  @HttpCode(200)
  @CredentialGuard.requires({
    operationId: 'openBillingPortal',
    security: [{ sessionCookie: [] }],
    organization: true,
    organizationPrecondition: true,
  })
  public async openPortal(
    @Query(new SubscriptionQueryPipe()) _query: object,
    @RequiredBody(OpenBillingPortalBody) body: z.output<typeof OpenBillingPortalBody>,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof OpenBillingPortalResponse>> {
    const result = conformBody(
      'billing-service',
      'openBillingPortal',
      OpenBillingPortalResponse,
      await relayUpstream(
        response,
        {
          403: ['organization.role-forbidden'],
          404: ['organization.not-found'],
          409: ['billing.customer-missing'],
        },
        () => this.portal.execute(body),
      ),
    );
    response.setHeader('Cache-Control', 'private, no-store');
    return result;
  }

  /** Records the request to the sales team, or answers the open one of the last 7 days. */
  @Post('sales-requests')
  @HttpCode(202)
  @CredentialGuard.requires({
    operationId: 'submitBillingSalesRequest',
    security: [{ sessionCookie: [] }],
    organization: true,
    organizationPrecondition: true,
  })
  public async submitSalesRequest(
    @Query(new SubscriptionQueryPipe()) _query: object,
    @RequiredBody(SubmitBillingSalesRequestBody)
    body: z.output<typeof SubmitBillingSalesRequestBody>,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof SubmitBillingSalesRequestResponse>> {
    const key = singleHeader(
      request,
      'Idempotency-Key',
      SubmitBillingSalesRequestHeader.shape['Idempotency-Key'],
    );
    const result = conformBody(
      'billing-service',
      'submitBillingSalesRequest',
      SubmitBillingSalesRequestResponse,
      await relayUpstream(
        response,
        {
          403: ['organization.role-forbidden'],
          404: ['organization.not-found'],
          409: ['billing.contact-email-required', 'idempotency.request-in-progress'],
          422: ['idempotency.key-reused'],
        },
        () => this.salesRequest.execute(body, key),
      ),
    );
    response.setHeader('Cache-Control', 'private, no-store');
    return result;
  }
  // #endregion
}
