import {
  CancelOrganizationDeletionBody,
  CancelOrganizationDeletionParams,
  ListOwnedOrganizationDeletionsQueryParams,
  ListOwnedOrganizationDeletionsResponse,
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
import { CancelOrganizationDeletion } from '../../../../application/use-cases/commands/owned/cancel-organization-deletion/cancel-organization-deletion.use-case.js';
import { ListOwnedOrganizationDeletions } from '../../../../application/use-cases/queries/owned/list-owned-organization-deletions/list-owned-organization-deletions.use-case.js';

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
 * Constant CANCEL_PROBLEMS
 *
 * @description
 * Client errors of organization-service that the cancellation answers as they are: no pending
 * deletion with this id belongs to an organization the caller owns
 * (`404 organization-deletion.not-found`, also once it was cancelled or its `deleteAt` passed).
 * A `404 user.not-found` cannot follow from the request: `503 upstream.failed`.
 *
 * @type {AcceptedProblems}
 */
const CANCEL_PROBLEMS: AcceptedProblems = {
  400: ['request.invalid'],
  404: ['organization-deletion.not-found'],
};

/** The body of the cancellation: the empty object `{}`. */
const CANCEL_BODY = CancelOrganizationDeletionBody.strict();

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
    throw new Error('A route of /v1/me/organization-deletions ran without a session.');
  }
  return session;
}

/**
 * Class OwnedOrganizationDeletionsController
 *
 * @description
 * The owner's pending deletions, from outside the organization
 * (`openapi/public/organizations.yaml`): list them across organizations, cancel one. Session only
 * (`403 auth.api-token-not-accepted` for a personal API token); no current organization and no
 * recent authentication are needed, since nobody has the context of an organization whose
 * deletion is scheduled. Every call names the user the introspection returned and is signed
 * without an organization. Every answer, errors included, carries
 * `Cache-Control: private, no-store` (see `createGatewayApplication`).
 */
@Controller('v1/me/organization-deletions')
@UseGuards(CredentialGuard, RateLimitGuard)
export class OwnedOrganizationDeletionsController {
  // #region Constructor
  /** Receives the use cases of the owner's pending deletions. */
  public constructor(
    @Inject(ListOwnedOrganizationDeletions)
    private readonly listing: ListOwnedOrganizationDeletions,
    @Inject(CancelOrganizationDeletion) private readonly cancelling: CancelOrganizationDeletion,
  ) {}
  // #endregion

  // #region Methods
  /** `GET /v1/me/organization-deletions`: one page, sorted by `deleteAt` then by id. */
  @Get()
  @CredentialGuard.requires({
    operationId: 'listOwnedOrganizationDeletions',
    security: [{ sessionCookie: [] }],
    organization: false,
  })
  public async listOwnedOrganizationDeletions(
    @Query(new ZodValidationPipe(ListOwnedOrganizationDeletionsQueryParams))
    query: z.output<typeof ListOwnedOrganizationDeletionsQueryParams>,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof ListOwnedOrganizationDeletionsResponse>> {
    const { userId } = sessionOf(request);
    const page = await relayUpstream(response, LIST_PROBLEMS, () =>
      this.listing.execute(userId, {
        ...(query.cursor === undefined ? {} : { cursor: query.cursor }),
        limit: query.limit,
      }),
    );
    return conformBody(
      ORGANIZATION_SERVICE,
      'listOwnedOrganizationDeletions',
      ListOwnedOrganizationDeletionsResponse,
      page,
    );
  }

  /**
   * `POST /v1/me/organization-deletions/{deletionId}/cancellation`: `204`, the organization is
   * back for its members. Never retried.
   */
  @Post(':deletionId/cancellation')
  @HttpCode(204)
  @CredentialGuard.requires({
    operationId: 'cancelOrganizationDeletion',
    security: [{ sessionCookie: [] }],
    organization: false,
  })
  public async cancelOrganizationDeletion(
    @Param(new ZodValidationPipe(CancelOrganizationDeletionParams))
    params: z.output<typeof CancelOrganizationDeletionParams>,
    @RequiredBody(CANCEL_BODY) _body: z.output<typeof CANCEL_BODY>,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const { userId } = sessionOf(request);
    await relayUpstream(response, CANCEL_PROBLEMS, () =>
      this.cancelling.execute(userId, params.deletionId),
    );
  }
  // #endregion
}
