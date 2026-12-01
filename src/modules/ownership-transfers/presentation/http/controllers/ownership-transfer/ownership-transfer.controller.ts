import {
  GetOwnershipTransferResponse,
  RequestOwnershipTransferBody,
  RequestOwnershipTransferHeader,
  RequestOwnershipTransferResponse,
} from '@cadenway/contracts/validators/public/organizations';
import { getOrganizationContext } from '@cadenway/nest-common';
import {
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { z } from 'zod';

import { toRequiredBody } from '../../../../../../presentation/http/mappers/request-body.mapper.js';
import {
  toIfMatchHeader,
  toRequestHeader,
} from '../../../../../../presentation/http/mappers/request-headers.mapper.js';
import { verifiedSessionOf } from '../../../../../../presentation/http/session/request-session.js';
import { publicProblem, withOperationTitle } from '../../../../../../problems/public-problem.js';
import { conformBody } from '../../../../../../problems/upstream-answer.js';
import {
  relaySessionUpstream,
  relayUpstream,
  type AcceptedProblems,
} from '../../../../../../problems/upstream-problem.js';
import { CredentialGuard } from '../../../../../auth/public/credential/credential-guard.js';
import { RateLimitGuard } from '../../../../../rate-limit/public/requests/rate-limit-guard.js';
import { AuthorizeOwnershipTransfer } from '../../../../application/use-cases/commands/ownership-transfers/authorize-ownership-transfer/authorize-ownership-transfer.use-case.js';
import { CancelOwnershipTransfer } from '../../../../application/use-cases/commands/ownership-transfers/cancel-ownership-transfer/cancel-ownership-transfer.use-case.js';
import { RequestOwnershipTransfer } from '../../../../application/use-cases/commands/ownership-transfers/request-ownership-transfer/request-ownership-transfer.use-case.js';
import { GetOwnershipTransfer } from '../../../../application/use-cases/queries/ownership-transfers/get-ownership-transfer/get-ownership-transfer.use-case.js';

/** The service of these routes, in a problem of an answer outside the public contract. */
const ORGANIZATION_SERVICE: string = 'organization-service';

/**
 * Constant READ_PROBLEMS
 *
 * @description
 * Client errors of organization-service that `GET /v1/organization/ownership-transfer` answers as
 * they are: a caller who is not the owner, no pending or expired transfer, a caller who left the
 * organization.
 *
 * @type {AcceptedProblems}
 */
const READ_PROBLEMS: AcceptedProblems = {
  400: ['request.invalid'],
  403: ['organization.role-forbidden'],
  404: ['ownership-transfer.not-found', 'organization.not-found'],
};

/**
 * Constant RECENT_AUTHENTICATION_PROBLEMS
 *
 * @description
 * The refusal of identity-service the request answers as it is: no recent authentication of the
 * session (`403 auth.reauthentication-required`, `details.methods`).
 *
 * @type {AcceptedProblems}
 */
const RECENT_AUTHENTICATION_PROBLEMS: AcceptedProblems = {
  403: ['auth.reauthentication-required'],
};

/**
 * Constant ENDED_SESSION
 *
 * @description
 * The internal `404` of identity-service meaning the session ended after its introspection:
 * `401 auth.session-expired`.
 *
 * @type {readonly string[]}
 */
const ENDED_SESSION: readonly string[] = ['session.not-found'];

/**
 * Constant REQUEST_PROBLEMS
 *
 * @description
 * Client errors of organization-service that `POST /v1/organization/ownership-transfer` answers
 * as they are, in the order it checks them: the owner again, the key
 * (`409 ownership-transfer.replay-superseded` with `details.transferId`,
 * `409 idempotency.request-in-progress`, `422 idempotency.key-reused`), `If-Match`
 * (`412 request.version-mismatch`, `details.version`), the member (`404 member.not-found`) and
 * its role (`422 ownership-transfer.recipient-ineligible`, `details.role`). A fresh key once the
 * organization made 60 transfer requests in the last hour answers `429 rate-limit.exceeded` with
 * `details.nextAvailableAt`, from which `relayUpstream` derives `Retry-After`; a replay is never
 * limited.
 *
 * @type {AcceptedProblems}
 */
const REQUEST_PROBLEMS: AcceptedProblems = {
  400: ['request.invalid'],
  403: ['organization.role-forbidden'],
  404: ['member.not-found', 'organization.not-found'],
  409: ['ownership-transfer.replay-superseded', 'idempotency.request-in-progress'],
  412: ['request.version-mismatch'],
  422: ['ownership-transfer.recipient-ineligible', 'idempotency.key-reused'],
  429: ['rate-limit.exceeded'],
};

/** Client errors of organization-service that the cancellation answers as they are. */
const CANCEL_PROBLEMS: AcceptedProblems = {
  400: ['request.invalid'],
  403: ['organization.role-forbidden'],
  404: ['organization.not-found'],
};

/** The body of a request: the proposed member only. */
const REQUEST_BODY = RequestOwnershipTransferBody.strict();

/**
 * Class OwnershipTransferController
 *
 * @description
 * The owner's side of the transfer of ownership of the current organization
 * (`openapi/public/organizations.yaml`): read the pending or expired transfer, ask a member to
 * become the owner, cancel the request. Session only: `CredentialGuard` answers a personal API
 * token `403 auth.api-token-not-accepted`, a request from another site `403 auth.csrf-rejected`
 * and a session without a current organization `403 organization.not-selected` (or
 * `organization.mfa-required`), before any call; `If-Organization-Match` is checked next. Every
 * answer, errors included, carries `Cache-Control: private, no-store`.
 *
 * Until organization-service enables the transfer routes, they answer `503 upstream.unavailable`
 * (`details.service: organization-service`) with `Retry-After`.
 */
@Controller('v1/organization/ownership-transfer')
@UseGuards(CredentialGuard, RateLimitGuard)
export class OwnershipTransferController {
  // #region Constructor
  /** Receives the use cases of the owner's side of the transfer. */
  public constructor(
    @Inject(GetOwnershipTransfer) private readonly reading: GetOwnershipTransfer,
    @Inject(AuthorizeOwnershipTransfer) private readonly authorizing: AuthorizeOwnershipTransfer,
    @Inject(RequestOwnershipTransfer) private readonly requesting: RequestOwnershipTransfer,
    @Inject(CancelOwnershipTransfer) private readonly cancelling: CancelOwnershipTransfer,
  ) {}
  // #endregion

  // #region Methods
  /**
   * `GET /v1/organization/ownership-transfer`: the latest transfer while pending or expired;
   * `404 ownership-transfer.not-found` titled "Aucun transfert de propriété en attente." otherwise.
   */
  @Get()
  @CredentialGuard.requires({
    operationId: 'getOwnershipTransfer',
    security: [{ sessionCookie: [] }],
    organization: true,
    organizationPrecondition: true,
  })
  public async getOwnershipTransfer(
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof GetOwnershipTransferResponse>> {
    let transfer: object;
    try {
      transfer = await relayUpstream(response, READ_PROBLEMS, () => this.reading.execute());
    } catch (error) {
      throw withOperationTitle('getOwnershipTransfer', error);
    }
    return conformBody(
      ORGANIZATION_SERVICE,
      'getOwnershipTransfer',
      GetOwnershipTransferResponse,
      transfer,
    );
  }

  /**
   * `POST /v1/organization/ownership-transfer`, with the checks in the order of the contract:
   *
   * 1. the caller is the owner, from the role of the introspection
   *    (`403 organization.role-forbidden`, before any call);
   * 2. the session authenticated recently, which identity-service decides
   *    (`403 auth.reauthentication-required` with `details.methods`; a session that ended since its
   *    introspection is `401 auth.session-expired`); organization-service is not called otherwise;
   * 3. `Idempotency-Key`, required (`400 request.invalid` with an issue on the header);
   * 4. `If-Match`, relayed unchanged (a blank one is `400 request.invalid`);
   * 5. the body; then organization-service checks the member and its role.
   *
   * `201` with `Location: /v1/organization/ownership-transfer`.
   *
   * @throws {Error} When the request carries no verified session: the guard did not run.
   */
  @Post()
  @HttpCode(201)
  @CredentialGuard.requires({
    operationId: 'requestOwnershipTransfer',
    security: [{ sessionCookie: [] }],
    organization: true,
    organizationPrecondition: true,
  })
  public async requestOwnershipTransfer(
    @Headers('idempotency-key') idempotencyKeyHeader: string | undefined,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof RequestOwnershipTransferResponse>> {
    const session = verifiedSessionOf(request);
    if (session === undefined) {
      throw new Error('POST /v1/organization/ownership-transfer ran without a session.');
    }
    const authorization = await relaySessionUpstream(
      response,
      RECENT_AUTHENTICATION_PROBLEMS,
      () =>
        this.authorizing.execute({
          role: getOrganizationContext()?.role ?? null,
          sessionId: session.sessionId,
        }),
      ENDED_SESSION,
    );
    if (authorization === 'role-forbidden') {
      throw publicProblem({ status: 403, code: 'organization.role-forbidden' });
    }
    const idempotencyKey: string = toRequestHeader(
      'Idempotency-Key',
      RequestOwnershipTransferHeader.shape['Idempotency-Key'],
      idempotencyKeyHeader,
    );
    const ifMatch: string | undefined = toIfMatchHeader(request.headers['if-match']);
    const body = toRequiredBody(request, REQUEST_BODY) as z.output<typeof REQUEST_BODY>;
    const transfer = await relayUpstream(response, REQUEST_PROBLEMS, () =>
      this.requesting.execute({
        memberId: body.memberId,
        idempotencyKey,
        ...(ifMatch === undefined ? {} : { ifMatch }),
      }),
    );
    response.setHeader('Location', '/v1/organization/ownership-transfer');
    return conformBody(
      ORGANIZATION_SERVICE,
      'requestOwnershipTransfer',
      RequestOwnershipTransferResponse,
      transfer,
    );
  }

  /** `DELETE /v1/organization/ownership-transfer`: `204`, also when none was pending. */
  @Delete()
  @HttpCode(204)
  @CredentialGuard.requires({
    operationId: 'cancelOwnershipTransfer',
    security: [{ sessionCookie: [] }],
    organization: true,
    organizationPrecondition: true,
  })
  public async cancelOwnershipTransfer(
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await relayUpstream(response, CANCEL_PROBLEMS, () => this.cancelling.execute());
  }
  // #endregion
}
