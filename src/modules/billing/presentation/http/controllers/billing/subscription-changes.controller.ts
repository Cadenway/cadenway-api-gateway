import {
  CancelBillingPlanChangeHeader,
  CancelBillingSeatChangeHeader,
  GetBillingSubscriptionDetailsResponse,
  ScheduleBillingPlanChangeBody,
  ScheduleBillingPlanChangeHeader,
  ScheduleBillingPlanChangeResponse,
  UpdateBillingSeatsBody,
  UpdateBillingSeatsHeader,
  UpdateBillingSeatsResponse,
} from '@cadenway/contracts/validators/public/billing';
import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { z } from 'zod';

import { RequiredBody } from '../../../../../../presentation/http/mappers/request-body.mapper.js';
import { withOperationTitle } from '../../../../../../problems/public-problem.js';
import { conformBody } from '../../../../../../problems/upstream-answer.js';
import {
  relayUpstream,
  type AcceptedProblems,
} from '../../../../../../problems/upstream-problem.js';
import { CredentialGuard } from '../../../../../auth/public/credential/credential-guard.js';
import { RateLimitGuard } from '../../../../../rate-limit/public/requests/rate-limit-guard.js';
import type { SubscriptionWrite } from '../../../../application/models/billing/subscription-write.model.js';
import { CancelPlanChange } from '../../../../application/use-cases/commands/billing/cancel-plan-change/cancel-plan-change.use-case.js';
import { CancelSeatChange } from '../../../../application/use-cases/commands/billing/cancel-seat-change/cancel-seat-change.use-case.js';
import { SchedulePlanChange } from '../../../../application/use-cases/commands/billing/schedule-plan-change/schedule-plan-change.use-case.js';
import { UpdateSeats } from '../../../../application/use-cases/commands/billing/update-seats/update-seats.use-case.js';
import { GetSubscriptionDetails } from '../../../../application/use-cases/queries/billing/get-subscription-details/get-subscription-details.use-case.js';
import { singleHeader } from '../../validation/billing/single-header.validation.js';
import { SubscriptionQueryPipe } from '../../validation/billing/subscription-query.validation.js';

const BILLING_SERVICE = 'billing-service';
const PRIVATE_NO_STORE = 'private, no-store';

/** The owner check of every route: a former owner or member, or a membership that is gone. */
const OWNER_PROBLEMS: AcceptedProblems = {
  403: ['organization.role-forbidden'],
  404: ['organization.not-found'],
};

/** The refusals shared by every subscription change: version, concurrency and key. */
const CHANGE_PROBLEMS: AcceptedProblems = {
  ...OWNER_PROBLEMS,
  409: ['billing.subscription-change-in-progress', 'idempotency.request-in-progress'],
  412: ['request.version-mismatch'],
  422: ['idempotency.key-reused'],
};

/** `updateBillingSeats`: the seats cannot be adjusted, or the quantity is below the seats in use. */
const SEATS_PROBLEMS: AcceptedProblems = {
  ...CHANGE_PROBLEMS,
  409: [
    'billing.seats-not-adjustable',
    'billing.seats-below-usage',
    'billing.subscription-change-in-progress',
    'idempotency.request-in-progress',
  ],
};

/** `scheduleBillingPlanChange`: no self-service subscription to leave, or usage above Free. */
const PLAN_CHANGE_PROBLEMS: AcceptedProblems = {
  ...CHANGE_PROBLEMS,
  409: [
    'billing.plan-change-unavailable',
    'billing.usage-exceeds-plan',
    'billing.subscription-change-in-progress',
    'idempotency.request-in-progress',
  ],
};

/**
 * The plan card of Organisation › Facturation (`openapi/public/billing.yaml`): the subscription
 * details with their `ETag`, the seat change, and the scheduled seat decrease and return to Free.
 *
 * Session only, on the selected organization (`If-Organization-Match` checked first). Every
 * request, a retried write included, confirms the active owner with Organization before Billing
 * is called. A write requires `If-Match` (`"<version>"`) and `Idempotency-Key`, both validated
 * before any call and relayed unchanged; Billing compares the version, owns the replay and
 * decides every rule. Writes are sent once and never retried by the gateway. Every answer,
 * errors included, carries `Cache-Control: private, no-store`; a success carries the `ETag` of
 * the subscription record.
 */
@Controller('v1/billing/subscription')
@UseGuards(CredentialGuard, RateLimitGuard)
export class SubscriptionChangesController {
  // #region Constructor
  /** Binds the owner-authorized subscription use cases. */
  public constructor(
    @Inject(GetSubscriptionDetails) private readonly details: GetSubscriptionDetails,
    @Inject(UpdateSeats) private readonly seats: UpdateSeats,
    @Inject(CancelSeatChange) private readonly seatCancellation: CancelSeatChange,
    @Inject(SchedulePlanChange) private readonly planChange: SchedulePlanChange,
    @Inject(CancelPlanChange) private readonly planCancellation: CancelPlanChange,
  ) {}
  // #endregion

  // #region Methods
  /** Returns the plan, seats, next invoice and payment details with the record `ETag`. */
  @Get('details')
  @CredentialGuard.requires({
    operationId: 'getBillingSubscriptionDetails',
    security: [{ sessionCookie: [] }],
    organization: true,
    organizationPrecondition: true,
  })
  public async getDetails(
    @Query(new SubscriptionQueryPipe()) _query: object,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof GetBillingSubscriptionDetailsResponse>> {
    const answer = await relayUpstream(response, OWNER_PROBLEMS, () => this.details.execute());
    const body = conformBody(
      BILLING_SERVICE,
      'getBillingSubscriptionDetails',
      GetBillingSubscriptionDetailsResponse,
      answer.body,
    );
    response.setHeader('Cache-Control', PRIVATE_NO_STORE);
    response.setHeader('ETag', answer.etag);
    return body;
  }

  /** Changes the billed seats and returns them with the new record `ETag`. */
  @Put('seats')
  @HttpCode(200)
  @CredentialGuard.requires({
    operationId: 'updateBillingSeats',
    security: [{ sessionCookie: [] }],
    organization: true,
    organizationPrecondition: true,
  })
  public async updateSeats(
    @Query(new SubscriptionQueryPipe()) _query: object,
    @RequiredBody(UpdateBillingSeatsBody) body: z.output<typeof UpdateBillingSeatsBody>,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof UpdateBillingSeatsResponse>> {
    const write = subscriptionWrite(request, UpdateBillingSeatsHeader);
    const answer = await relayChange('updateBillingSeats', response, SEATS_PROBLEMS, () =>
      this.seats.execute(body, write),
    );
    const result = conformBody(
      BILLING_SERVICE,
      'updateBillingSeats',
      UpdateBillingSeatsResponse,
      answer.body,
    );
    response.setHeader('Cache-Control', PRIVATE_NO_STORE);
    response.setHeader('ETag', answer.etag);
    return result;
  }

  /** Cancels the seat decrease scheduled for the renewal and answers the record `ETag`. */
  @Delete('scheduled-seat-change')
  @HttpCode(204)
  @CredentialGuard.requires({
    operationId: 'cancelBillingSeatChange',
    security: [{ sessionCookie: [] }],
    organization: true,
    organizationPrecondition: true,
  })
  public async cancelSeatChange(
    @Query(new SubscriptionQueryPipe()) _query: object,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const write = subscriptionWrite(request, CancelBillingSeatChangeHeader);
    const { etag } = await relayChange('cancelBillingSeatChange', response, CHANGE_PROBLEMS, () =>
      this.seatCancellation.execute(write),
    );
    response.setHeader('Cache-Control', PRIVATE_NO_STORE);
    response.setHeader('ETag', etag);
  }

  /** Schedules the return to Free at the renewal and returns it with the new record `ETag`. */
  @Put('scheduled-plan-change')
  @HttpCode(200)
  @CredentialGuard.requires({
    operationId: 'scheduleBillingPlanChange',
    security: [{ sessionCookie: [] }],
    organization: true,
    organizationPrecondition: true,
  })
  public async schedulePlanChange(
    @Query(new SubscriptionQueryPipe()) _query: object,
    @RequiredBody(ScheduleBillingPlanChangeBody)
    body: z.output<typeof ScheduleBillingPlanChangeBody>,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof ScheduleBillingPlanChangeResponse>> {
    const write = subscriptionWrite(request, ScheduleBillingPlanChangeHeader);
    const answer = await relayChange(
      'scheduleBillingPlanChange',
      response,
      PLAN_CHANGE_PROBLEMS,
      () => this.planChange.execute(body, write),
    );
    const result = conformBody(
      BILLING_SERVICE,
      'scheduleBillingPlanChange',
      ScheduleBillingPlanChangeResponse,
      answer.body,
    );
    response.setHeader('Cache-Control', PRIVATE_NO_STORE);
    response.setHeader('ETag', answer.etag);
    return result;
  }

  /** Cancels the scheduled return to Free and answers the record `ETag`. */
  @Delete('scheduled-plan-change')
  @HttpCode(204)
  @CredentialGuard.requires({
    operationId: 'cancelBillingPlanChange',
    security: [{ sessionCookie: [] }],
    organization: true,
    organizationPrecondition: true,
  })
  public async cancelPlanChange(
    @Query(new SubscriptionQueryPipe()) _query: object,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const write = subscriptionWrite(request, CancelBillingPlanChangeHeader);
    const { etag } = await relayChange('cancelBillingPlanChange', response, CHANGE_PROBLEMS, () =>
      this.planCancellation.execute(write),
    );
    response.setHeader('Cache-Control', PRIVATE_NO_STORE);
    response.setHeader('ETag', etag);
  }
  // #endregion
}

/** Header validators of a subscription change: the required `If-Match` and `Idempotency-Key`. */
type SubscriptionWriteHeader =
  | typeof UpdateBillingSeatsHeader
  | typeof CancelBillingSeatChangeHeader
  | typeof ScheduleBillingPlanChangeHeader
  | typeof CancelBillingPlanChangeHeader;

/**
 * Relays a subscription change as `relayUpstream` does, with the title its operation gives a
 * version mismatch ("The subscription changed in the meantime.").
 */
async function relayChange<TResult>(
  operationId: string,
  response: Response,
  accepted: AcceptedProblems,
  call: () => Promise<TResult>,
): Promise<TResult> {
  try {
    return await relayUpstream(response, accepted, call);
  } catch (error: unknown) {
    throw withOperationTitle(operationId, error);
  }
}

/** Reads and validates the version and the key of a subscription change before any call. */
function subscriptionWrite(request: Request, header: SubscriptionWriteHeader): SubscriptionWrite {
  return {
    ifMatch: singleHeader(request, 'If-Match', header.shape['If-Match']),
    idempotencyKey: singleHeader(request, 'Idempotency-Key', header.shape['Idempotency-Key']),
  };
}
