import {
  GetOrganizationDeletionImpactResponse,
  ScheduleOrganizationDeletionBody,
  ScheduleOrganizationDeletionHeader,
  ScheduleOrganizationDeletionResponse,
} from '@cadenway/contracts/validators/public/organizations';
import { getOrganizationContext } from '@cadenway/nest-common';
import {
  Controller,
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
import { publicProblem } from '../../../../../../problems/public-problem.js';
import { conformBody } from '../../../../../../problems/upstream-answer.js';
import {
  relaySessionUpstream,
  relayUpstream,
  type AcceptedProblems,
} from '../../../../../../problems/upstream-problem.js';
import { CredentialGuard } from '../../../../../auth/public/credential/credential-guard.js';
import { RateLimitGuard } from '../../../../../rate-limit/public/requests/rate-limit-guard.js';
import { AuthorizeOrganizationDeletion } from '../../../../application/use-cases/commands/deletion/authorize-organization-deletion/authorize-organization-deletion.use-case.js';
import { ScheduleOrganizationDeletion } from '../../../../application/use-cases/commands/deletion/schedule-organization-deletion/schedule-organization-deletion.use-case.js';
import { GetOrganizationDeletionImpact } from '../../../../application/use-cases/queries/deletion/get-organization-deletion-impact/get-organization-deletion-impact.use-case.js';

/** The service of these routes, in a problem of an answer outside the public contract. */
const ORGANIZATION_SERVICE: string = 'organization-service';

/**
 * Constant IMPACT_PROBLEMS
 *
 * @description
 * Client errors of organization-service that `GET /v1/organization/deletion-impact` answers as
 * they are: a caller who is not the owner, a caller who left the organization.
 *
 * @type {AcceptedProblems}
 */
const IMPACT_PROBLEMS: AcceptedProblems = {
  400: ['request.invalid'],
  403: ['organization.role-forbidden'],
  404: ['organization.not-found'],
};

/**
 * Constant RECENT_AUTHENTICATION_PROBLEMS
 *
 * @description
 * The refusal of identity-service the scheduling answers as it is: no recent authentication of
 * the session (`403 auth.reauthentication-required`, `details.methods`).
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
 * Constant SCHEDULE_PROBLEMS
 *
 * @description
 * Client errors of organization-service that `POST /v1/organization/deletion` answers as they
 * are, in the order it checks them: the owner again, the key
 * (`409 organization.deletion-replay-superseded` with `details.deletionId`,
 * `409 idempotency.request-in-progress`, `422 idempotency.key-reused`), `If-Match`
 * (`412 request.version-mismatch`), the confirmation
 * (`422 organization.deletion-confirmation-mismatch`) and a deletion already pending
 * (`409 organization.deletion-scheduled` with `details.deleteAt`).
 *
 * @type {AcceptedProblems}
 */
const SCHEDULE_PROBLEMS: AcceptedProblems = {
  400: ['request.invalid'],
  403: ['organization.role-forbidden'],
  404: ['organization.not-found'],
  409: [
    'organization.deletion-scheduled',
    'organization.deletion-replay-superseded',
    'idempotency.request-in-progress',
  ],
  412: ['request.version-mismatch'],
  422: ['organization.deletion-confirmation-mismatch', 'idempotency.key-reused'],
};

/** The body of the scheduling: the typed name only. */
const SCHEDULE_BODY = ScheduleOrganizationDeletionBody.strict();

/**
 * Class OrganizationDeletionController
 *
 * @description
 * The owner's side of the deletion of the current organization
 * (`openapi/public/organizations.yaml`): read what the deletion removes, schedule it. Session
 * only: `CredentialGuard` answers a personal API token `403 auth.api-token-not-accepted`, a
 * request from another site `403 auth.csrf-rejected` and a session without a current
 * organization `403 organization.not-selected` (or `organization.mfa-required`), before any call;
 * `If-Organization-Match` is checked next. Every answer, errors included, carries
 * `Cache-Control: private, no-store`.
 *
 * Until organization-service enables the deletion routes, they answer
 * `503 upstream.unavailable` (`details.service: organization-service`) with `Retry-After`.
 */
@Controller('v1/organization')
@UseGuards(CredentialGuard, RateLimitGuard)
export class OrganizationDeletionController {
  // #region Constructor
  /** Receives the use cases of the owner's side of the deletion. */
  public constructor(
    @Inject(GetOrganizationDeletionImpact) private readonly impact: GetOrganizationDeletionImpact,
    @Inject(AuthorizeOrganizationDeletion)
    private readonly authorizing: AuthorizeOrganizationDeletion,
    @Inject(ScheduleOrganizationDeletion) private readonly scheduling: ScheduleOrganizationDeletion,
  ) {}
  // #endregion

  // #region Methods
  /**
   * `GET /v1/organization/deletion-impact`: the members and guests from organization-service,
   * which checks the owner first, then the spaces and tasks of task-service and the bytes of
   * billing-service; a part those cannot give is `null` and named in `partial`.
   */
  @Get('deletion-impact')
  @CredentialGuard.requires({
    operationId: 'getOrganizationDeletionImpact',
    security: [{ sessionCookie: [] }],
    organization: true,
    organizationPrecondition: true,
  })
  public async getOrganizationDeletionImpact(
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof GetOrganizationDeletionImpactResponse>> {
    const impact = await relayUpstream(response, IMPACT_PROBLEMS, () => this.impact.execute());
    return conformBody(
      ORGANIZATION_SERVICE,
      'getOrganizationDeletionImpact',
      GetOrganizationDeletionImpactResponse,
      {
        members: impact.members,
        guests: impact.guests,
        spaces: impact.spaces,
        tasks: impact.tasks,
        storageBytes: impact.storageBytes,
        partial: [...impact.partial],
      },
    );
  }

  /**
   * `POST /v1/organization/deletion`, with the checks in the order of the contract:
   *
   * 1. the caller is the owner, from the role of the introspection
   *    (`403 organization.role-forbidden`, before any call);
   * 2. the session authenticated recently, which identity-service decides
   *    (`403 auth.reauthentication-required` with `details.methods`; a session that ended since its
   *    introspection is `401 auth.session-expired`); organization-service is not called otherwise;
   * 3. `Idempotency-Key`, required (`400 request.invalid` with an issue on the header);
   * 4. `If-Match`, relayed unchanged (a blank one is `400 request.invalid`);
   * 5. the body; then organization-service checks the owner, the key, the version, the
   *    confirmation and a pending deletion.
   *
   * `202` with the scheduled deletion. Sent once, never retried by the gateway.
   *
   * @throws {Error} When the request carries no verified session: the guard did not run.
   */
  @Post('deletion')
  @HttpCode(202)
  @CredentialGuard.requires({
    operationId: 'scheduleOrganizationDeletion',
    security: [{ sessionCookie: [] }],
    organization: true,
    organizationPrecondition: true,
  })
  public async scheduleOrganizationDeletion(
    @Headers('idempotency-key') idempotencyKeyHeader: string | undefined,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof ScheduleOrganizationDeletionResponse>> {
    const session = verifiedSessionOf(request);
    if (session === undefined) {
      throw new Error('POST /v1/organization/deletion ran without a session.');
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
      ScheduleOrganizationDeletionHeader.shape['Idempotency-Key'],
      idempotencyKeyHeader,
    );
    const ifMatch: string | undefined = toIfMatchHeader(request.headers['if-match']);
    const body = toRequiredBody(request, SCHEDULE_BODY) as z.output<typeof SCHEDULE_BODY>;
    const scheduled = await relayUpstream(response, SCHEDULE_PROBLEMS, () =>
      this.scheduling.execute({
        confirmationName: body.confirmationName,
        idempotencyKey,
        ...(ifMatch === undefined ? {} : { ifMatch }),
      }),
    );
    return conformBody(
      ORGANIZATION_SERVICE,
      'scheduleOrganizationDeletion',
      ScheduleOrganizationDeletionResponse,
      scheduled,
    );
  }
  // #endregion
}
