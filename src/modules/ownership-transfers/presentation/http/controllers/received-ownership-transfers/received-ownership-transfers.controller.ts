import {
  AcceptOwnershipTransferBody,
  AcceptOwnershipTransferParams,
  AcceptOwnershipTransferResponse,
  DeclineOwnershipTransferBody,
  DeclineOwnershipTransferParams,
  ListReceivedOwnershipTransfersQueryParams,
  ListReceivedOwnershipTransfersResponse,
} from '@cadenway/contracts/validators/public/organizations';
import { ZodValidationPipe } from '@cadenway/nest-common';
import {
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { z } from 'zod';

import { RequiredBody } from '../../../../../../presentation/http/mappers/request-body.mapper.js';
import {
  verifiedSessionOf,
  type RequestSession,
} from '../../../../../../presentation/http/session/request-session.js';
import { conformBody } from '../../../../../../problems/upstream-answer.js';
import {
  relayUpstream,
  type AcceptedProblems,
} from '../../../../../../problems/upstream-problem.js';
import { CredentialGuard } from '../../../../../auth/public/credential/credential-guard.js';
import { RateLimitGuard } from '../../../../../rate-limit/public/requests/rate-limit-guard.js';
import { AcceptOwnershipTransfer } from '../../../../application/use-cases/commands/received/accept-ownership-transfer/accept-ownership-transfer.use-case.js';
import { DeclineOwnershipTransfer } from '../../../../application/use-cases/commands/received/decline-ownership-transfer/decline-ownership-transfer.use-case.js';
import { ListReceivedOwnershipTransfers } from '../../../../application/use-cases/queries/received/list-received-ownership-transfers/list-received-ownership-transfers.use-case.js';

/** The service of these routes, in a problem of an answer outside the public contract. */
const ORGANIZATION_SERVICE: string = 'organization-service';

/**
 * Constant LIST_PROBLEMS
 *
 * @description
 * Client errors of organization-service that the list answers as they are. A `404 user.not-found`
 * (a path user that is not the actor) cannot follow from the request: `503 upstream.failed`.
 *
 * @type {AcceptedProblems}
 */
const LIST_PROBLEMS: AcceptedProblems = {
  400: ['request.invalid'],
};

/**
 * Constant ANSWER_PROBLEMS
 *
 * @description
 * Client errors of organization-service that the acceptance and the decline answer as they are:
 * no transfer proposes the caller (`404 ownership-transfer.not-found`, also for an account
 * reserved for deletion), the transfer is no longer pending
 * (`409 ownership-transfer.not-pending`, `details.status`, titled after it).
 *
 * @type {AcceptedProblems}
 */
const ANSWER_PROBLEMS: AcceptedProblems = {
  400: ['request.invalid'],
  404: ['ownership-transfer.not-found'],
  409: ['ownership-transfer.not-pending'],
};

/** The body of the acceptance: the empty object `{}`. */
const ACCEPT_BODY = AcceptOwnershipTransferBody.strict();

/** The body of the decline: the empty object `{}`. */
const DECLINE_BODY = DeclineOwnershipTransferBody.strict();

/**
 * Function sessionOf
 *
 * @description
 * The verified session of a request of these routes.
 *
 * @param {Request} request - Incoming request.
 * @returns {RequestSession} The session.
 * @throws {Error} When the request carries none: the guard did not run.
 */
function sessionOf(request: Request): RequestSession {
  const session = verifiedSessionOf(request);
  if (session === undefined) {
    throw new Error('A route of /v1/me/ownership-transfers ran without a session.');
  }
  return session;
}

/**
 * Class ReceivedOwnershipTransfersController
 *
 * @description
 * The proposed owner's side of the transfer of ownership (`openapi/public/organizations.yaml`):
 * list the transfers proposed to the caller across organizations, accept or decline one. Session
 * only (`403 auth.api-token-not-accepted` for a personal API token); no current organization is
 * needed. Every call names the user the introspection returned and is signed without an
 * organization. Every answer, errors included, carries `Cache-Control: private, no-store` (see
 * `createGatewayApplication`).
 */
@Controller('v1/me/ownership-transfers')
@UseGuards(CredentialGuard, RateLimitGuard)
export class ReceivedOwnershipTransfersController {
  // #region Constructor
  /** Receives the use cases of the proposed owner's side. */
  public constructor(
    @Inject(ListReceivedOwnershipTransfers)
    private readonly listing: ListReceivedOwnershipTransfers,
    @Inject(AcceptOwnershipTransfer) private readonly acceptance: AcceptOwnershipTransfer,
    @Inject(DeclineOwnershipTransfer) private readonly decline: DeclineOwnershipTransfer,
  ) {}
  // #endregion

  // #region Methods
  /** `GET /v1/me/ownership-transfers`: one page of pending transfers, the most recent first. */
  @Get()
  @CredentialGuard.requires({
    operationId: 'listReceivedOwnershipTransfers',
    security: [{ sessionCookie: [] }],
    organization: false,
  })
  public async listReceivedOwnershipTransfers(
    @Query(new ZodValidationPipe(ListReceivedOwnershipTransfersQueryParams))
    query: z.output<typeof ListReceivedOwnershipTransfersQueryParams>,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof ListReceivedOwnershipTransfersResponse>> {
    const { userId } = sessionOf(request);
    const page = await relayUpstream(response, LIST_PROBLEMS, () =>
      this.listing.execute(userId, {
        ...(query.cursor === undefined ? {} : { cursor: query.cursor }),
        limit: query.limit,
      }),
    );
    return conformBody(
      ORGANIZATION_SERVICE,
      'listReceivedOwnershipTransfers',
      ListReceivedOwnershipTransfersResponse,
      page,
    );
  }

  /**
   * `POST /v1/me/ownership-transfers/{transferId}/accept`: the caller is the owner, `200` with the
   * accepted transfer. Never retried.
   */
  @Post(':transferId/accept')
  @HttpCode(200)
  @CredentialGuard.requires({
    operationId: 'acceptOwnershipTransfer',
    security: [{ sessionCookie: [] }],
    organization: false,
  })
  public async acceptOwnershipTransfer(
    @Param(new ZodValidationPipe(AcceptOwnershipTransferParams))
    params: z.output<typeof AcceptOwnershipTransferParams>,
    @RequiredBody(ACCEPT_BODY) _body: z.output<typeof ACCEPT_BODY>,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof AcceptOwnershipTransferResponse>> {
    const { userId } = sessionOf(request);
    const transfer = await relayUpstream(response, ANSWER_PROBLEMS, () =>
      this.acceptance.execute(userId, params.transferId),
    );
    return conformBody(
      ORGANIZATION_SERVICE,
      'acceptOwnershipTransfer',
      AcceptOwnershipTransferResponse,
      transfer,
    );
  }

  /** `POST /v1/me/ownership-transfers/{transferId}/decline`: `204`. Never retried. */
  @Post(':transferId/decline')
  @HttpCode(204)
  @CredentialGuard.requires({
    operationId: 'declineOwnershipTransfer',
    security: [{ sessionCookie: [] }],
    organization: false,
  })
  public async declineOwnershipTransfer(
    @Param(new ZodValidationPipe(DeclineOwnershipTransferParams))
    params: z.output<typeof DeclineOwnershipTransferParams>,
    @RequiredBody(DECLINE_BODY) _body: z.output<typeof DECLINE_BODY>,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const { userId } = sessionOf(request);
    await relayUpstream(response, ANSWER_PROBLEMS, () =>
      this.decline.execute(userId, params.transferId),
    );
  }
  // #endregion
}
