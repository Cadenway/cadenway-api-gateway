import {
  CreateInvitationLinkBody,
  CreateInvitationLinkHeader,
  CreateInvitationLinkResponse,
  GetInvitationLinkResponse,
  RegenerateInvitationLinkBody,
  RegenerateInvitationLinkHeader,
  RegenerateInvitationLinkResponse,
} from '@cadenway/contracts/validators/public/members';
import {
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import type { z } from 'zod';

import { RequiredBody } from '../../../../../../presentation/http/mappers/request-body.mapper.js';
import { toRequestHeader } from '../../../../../../presentation/http/mappers/request-headers.mapper.js';
import { conformBody } from '../../../../../../problems/upstream-answer.js';
import {
  relayUpstream,
  type AcceptedProblems,
} from '../../../../../../problems/upstream-problem.js';
import { CredentialGuard } from '../../../../../auth/public/credential/credential-guard.js';
import { RateLimitGuard } from '../../../../../rate-limit/public/requests/rate-limit-guard.js';
import { CreateInvitationLink } from '../../../../application/use-cases/commands/invitation-links/create-invitation-link/create-invitation-link.use-case.js';
import { DisableInvitationLink } from '../../../../application/use-cases/commands/invitation-links/disable-invitation-link/disable-invitation-link.use-case.js';
import { RegenerateInvitationLink } from '../../../../application/use-cases/commands/invitation-links/regenerate-invitation-link/regenerate-invitation-link.use-case.js';
import { GetInvitationLink } from '../../../../application/use-cases/queries/invitation-links/get-invitation-link/get-invitation-link.use-case.js';

/** The service of these routes, in a problem of an answer outside the public contract. */
const ORGANIZATION_SERVICE: string = 'organization-service';

/**
 * Constant READ_PROBLEMS
 *
 * @description
 * Client errors of organization-service that `GET /v1/organization/invitation-link` answers as
 * they are: a member or a guest (`403 organization.role-forbidden`), no link
 * (`404 invitation-link.not-found`).
 *
 * @type {AcceptedProblems}
 */
const READ_PROBLEMS: AcceptedProblems = {
  400: ['request.invalid'],
  403: ['organization.role-forbidden'],
  404: ['invitation-link.not-found'],
};

/**
 * Constant KEYED_PROBLEMS
 *
 * @description
 * The refusals of the `Idempotency-Key` of a creation or a regeneration: the key replays a link
 * a later change replaced (`409 invitation-link.replay-superseded`, `details.invitationLinkId`),
 * the original request still runs (`409 idempotency.request-in-progress`), the key went with
 * another body (`422 idempotency.key-reused`). The last two keep the reason phrase of their status.
 * A fresh key once the organization made 60 such writes in the last hour answers
 * `429 rate-limit.exceeded` with `details.nextAvailableAt`, from which `relayUpstream` derives
 * `Retry-After`; a replay is never limited.
 *
 * @type {AcceptedProblems}
 */
const KEYED_PROBLEMS: AcceptedProblems = {
  409: ['invitation-link.replay-superseded', 'idempotency.request-in-progress'],
  422: ['idempotency.key-reused'],
  429: ['rate-limit.exceeded'],
};

/** Client errors of the creation: a caller who left the organization is `404`. */
const CREATE_PROBLEMS: AcceptedProblems = {
  ...KEYED_PROBLEMS,
  400: ['request.invalid'],
  403: ['organization.role-forbidden'],
  404: ['organization.not-found'],
};

/** Client errors of the disabling. */
const DISABLE_PROBLEMS: AcceptedProblems = {
  400: ['request.invalid'],
  403: ['organization.role-forbidden'],
  404: ['organization.not-found'],
};

/** Client errors of the regeneration: without a link, `404 invitation-link.not-found`. */
const REGENERATE_PROBLEMS: AcceptedProblems = {
  ...KEYED_PROBLEMS,
  400: ['request.invalid'],
  403: ['organization.role-forbidden'],
  404: ['invitation-link.not-found'],
};

/**
 * Constant LINK_ALIASES
 *
 * @description
 * On the read and the regeneration, whose `404` declares only `invitation-link.not-found`, a
 * caller who left the organization (`404 organization.not-found`) gets that code.
 *
 * @type {Readonly<Record<string, string>>}
 */
const LINK_ALIASES: Readonly<Record<string, string>> = {
  'organization.not-found': 'invitation-link.not-found',
};

/** The body of a creation: no member beyond those of the contract. */
const CREATE_BODY = CreateInvitationLinkBody.strict();

/** The body of a regeneration: the empty object `{}`. */
const REGENERATE_BODY = RegenerateInvitationLinkBody.strict();

/**
 * Class OrganizationInvitationLinkController
 *
 * @description
 * The reusable invitation link of the current organization (`openapi/public/members.yaml`): read
 * it with its token, create it (replacing any previous one), disable it and regenerate its token.
 * Session only: `CredentialGuard` answers a personal API token `403 auth.api-token-not-accepted`
 * and a session without a current organization `403 organization.not-selected` (or
 * `organization.mfa-required`), before any call; `If-Organization-Match` is checked next.
 * organization-service decides who may (owner and admins). The creation and the regeneration
 * require `Idempotency-Key` (`400 request.invalid` with an issue on the header before any call),
 * relayed unchanged so that a retry replays the token it answered instead of rotating it again.
 * Every answer, errors included, carries `Cache-Control: private, no-store`: it holds the token.
 */
@Controller('v1/organization/invitation-link')
@UseGuards(CredentialGuard, RateLimitGuard)
export class OrganizationInvitationLinkController {
  // #region Constructor
  /** Receives the use cases of the invitation link of the current organization. */
  public constructor(
    @Inject(GetInvitationLink) private readonly reading: GetInvitationLink,
    @Inject(CreateInvitationLink) private readonly creation: CreateInvitationLink,
    @Inject(DisableInvitationLink) private readonly disabling: DisableInvitationLink,
    @Inject(RegenerateInvitationLink) private readonly regeneration: RegenerateInvitationLink,
  ) {}
  // #endregion

  // #region Methods
  /** `GET /v1/organization/invitation-link`: the link, expired or not, with its token. */
  @Get()
  @CredentialGuard.requires({
    operationId: 'getInvitationLink',
    security: [{ sessionCookie: [] }],
    organization: true,
    organizationPrecondition: true,
  })
  public async getInvitationLink(
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof GetInvitationLinkResponse>> {
    const link = await relayUpstream(
      response,
      READ_PROBLEMS,
      () => this.reading.execute(),
      LINK_ALIASES,
    );
    return conformBody(ORGANIZATION_SERVICE, 'getInvitationLink', GetInvitationLinkResponse, link);
  }

  /**
   * `POST /v1/organization/invitation-link`: a new link with a new token, `201` with
   * `Location: /v1/organization/invitation-link`.
   */
  @Post()
  @HttpCode(201)
  @CredentialGuard.requires({
    operationId: 'createInvitationLink',
    security: [{ sessionCookie: [] }],
    organization: true,
    organizationPrecondition: true,
  })
  public async createInvitationLink(
    @Headers('idempotency-key') idempotencyKeyHeader: string | undefined,
    @RequiredBody(CREATE_BODY) body: z.output<typeof CREATE_BODY>,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof CreateInvitationLinkResponse>> {
    const idempotencyKey: string = toRequestHeader(
      'Idempotency-Key',
      CreateInvitationLinkHeader.shape['Idempotency-Key'],
      idempotencyKeyHeader,
    );
    const link = await relayUpstream(response, CREATE_PROBLEMS, () =>
      this.creation.execute(
        {
          ...(body.role === undefined ? {} : { role: body.role }),
          ...(body.validityDays === undefined ? {} : { validityDays: body.validityDays }),
          ...(body.allowedEmailDomain === undefined
            ? {}
            : { allowedEmailDomain: body.allowedEmailDomain }),
        },
        idempotencyKey,
      ),
    );
    response.setHeader('Location', '/v1/organization/invitation-link');
    return conformBody(
      ORGANIZATION_SERVICE,
      'createInvitationLink',
      CreateInvitationLinkResponse,
      link,
    );
  }

  /** `DELETE /v1/organization/invitation-link`: `204`, also when there was no link. */
  @Delete()
  @HttpCode(204)
  @CredentialGuard.requires({
    operationId: 'disableInvitationLink',
    security: [{ sessionCookie: [] }],
    organization: true,
    organizationPrecondition: true,
  })
  public async disableInvitationLink(
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await relayUpstream(response, DISABLE_PROBLEMS, () => this.disabling.execute());
  }

  /**
   * `POST /v1/organization/invitation-link/regenerate`: the link with a new token and expiry,
   * `200`.
   */
  @Post('regenerate')
  @HttpCode(200)
  @CredentialGuard.requires({
    operationId: 'regenerateInvitationLink',
    security: [{ sessionCookie: [] }],
    organization: true,
    organizationPrecondition: true,
  })
  public async regenerateInvitationLink(
    @Headers('idempotency-key') idempotencyKeyHeader: string | undefined,
    @RequiredBody(REGENERATE_BODY) _body: z.output<typeof REGENERATE_BODY>,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof RegenerateInvitationLinkResponse>> {
    const idempotencyKey: string = toRequestHeader(
      'Idempotency-Key',
      RegenerateInvitationLinkHeader.shape['Idempotency-Key'],
      idempotencyKeyHeader,
    );
    const link = await relayUpstream(
      response,
      REGENERATE_PROBLEMS,
      () => this.regeneration.execute(idempotencyKey),
      LINK_ALIASES,
    );
    return conformBody(
      ORGANIZATION_SERVICE,
      'regenerateInvitationLink',
      RegenerateInvitationLinkResponse,
      link,
    );
  }
  // #endregion
}
