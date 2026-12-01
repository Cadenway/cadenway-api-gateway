import {
  AcceptInvitationLinkBody,
  AcceptInvitationLinkResponse,
  InspectInvitationLinkBody,
  InspectInvitationLinkResponse,
} from '@cadenway/contracts/validators/public/members';
import { Controller, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { z } from 'zod';

import { RequiredBody } from '../../../../../../presentation/http/mappers/request-body.mapper.js';
import { verifiedSessionOf } from '../../../../../../presentation/http/session/request-session.js';
import { conformBody } from '../../../../../../problems/upstream-answer.js';
import {
  relayUpstream,
  type AcceptedProblems,
} from '../../../../../../problems/upstream-problem.js';
import { CredentialGuard } from '../../../../../auth/public/credential/credential-guard.js';
import { CsrfGuard } from '../../../../../auth/public/session/csrf-guard.js';
import { RateLimitGuard } from '../../../../../rate-limit/public/requests/rate-limit-guard.js';
import { AcceptInvitationLink } from '../../../../application/use-cases/commands/joining/accept-invitation-link/accept-invitation-link.use-case.js';
import { InspectInvitationLink } from '../../../../application/use-cases/queries/joining/inspect-invitation-link/inspect-invitation-link.use-case.js';

/** The service of these routes, in a problem of an answer outside the public contract. */
const ORGANIZATION_SERVICE: string = 'organization-service';

/**
 * Constant INSPECT_PROBLEMS
 *
 * @description
 * Client errors of organization-service that `POST /v1/invitation-links/inspection` answers as
 * they are: a token that is not a working one, malformed included (`404 invitation-link.not-found`),
 * an expired link (`409 invitation-link.expired`, `details.expiresAt`).
 *
 * @type {AcceptedProblems}
 */
const INSPECT_PROBLEMS: AcceptedProblems = {
  400: ['request.invalid'],
  404: ['invitation-link.not-found'],
  409: ['invitation-link.expired'],
};

/**
 * Constant ACCEPT_PROBLEMS
 *
 * @description
 * Client errors of organization-service that `POST /v1/invitation-links/acceptance` answers as
 * they are, in the order it checks them: the token, the expiry, the domain
 * (`403 invitation-link.email-domain-mismatch`, `details.allowedEmailDomain`), the account not
 * synchronized yet (`404 user.not-synchronized`), the seats
 * (`409 organization.seat-quota-exceeded`). A `404 user.not-found` (a path user that is not the
 * actor) cannot follow from the request: `503 upstream.failed`.
 *
 * @type {AcceptedProblems}
 */
const ACCEPT_PROBLEMS: AcceptedProblems = {
  400: ['request.invalid'],
  403: ['invitation-link.email-domain-mismatch'],
  404: ['invitation-link.not-found', 'user.not-synchronized'],
  409: ['invitation-link.expired', 'organization.seat-quota-exceeded'],
};

/** The body of the inspection: the token only. */
const INSPECT_BODY = InspectInvitationLinkBody.strict();

/** The body of the acceptance: the token only. */
const ACCEPT_BODY = AcceptInvitationLinkBody.strict();

/**
 * Class InvitationLinkJoiningController
 *
 * @description
 * Joining an organization with its invitation link (`openapi/public/members.yaml`): the join page
 * reads the organization of a token, then the signed-in person joins. The token travels in the
 * body only, never in a URL, and is never logged.
 *
 * - The inspection needs no session (`security: []`): `CsrfGuard` requires an allowed `Origin`
 *   and `Content-Type: application/json` first, `CredentialGuard` reads neither the cookie nor a
 *   bearer token, so a session sent is ignored, and `RateLimitGuard` counts the request on the
 *   client address (60 per minute), so that tokens cannot be guessed. organization-service sees
 *   the actor `anonymous`. The answer carries `Cache-Control: no-store` (see
 *   `InvitationLinksModule`).
 * - The acceptance needs the session cookie (a personal API token gets
 *   `403 auth.api-token-not-accepted`) but no current organization; it names the user of the
 *   session.
 */
@Controller('v1/invitation-links')
export class InvitationLinkJoiningController {
  // #region Constructor
  /** Receives the use cases of joining with a link. */
  public constructor(
    @Inject(InspectInvitationLink) private readonly inspection: InspectInvitationLink,
    @Inject(AcceptInvitationLink) private readonly acceptance: AcceptInvitationLink,
  ) {}
  // #endregion

  // #region Methods
  /** `POST /v1/invitation-links/inspection`: the organization, role, domain and expiry of a link. */
  @Post('inspection')
  @HttpCode(200)
  @UseGuards(CsrfGuard, CredentialGuard, RateLimitGuard)
  @CredentialGuard.requires({
    operationId: 'inspectInvitationLink',
    security: [],
    organization: false,
  })
  public async inspectInvitationLink(
    @RequiredBody(INSPECT_BODY) body: z.output<typeof INSPECT_BODY>,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof InspectInvitationLinkResponse>> {
    const preview = await relayUpstream(response, INSPECT_PROBLEMS, () =>
      this.inspection.execute(body.token),
    );
    return conformBody(
      ORGANIZATION_SERVICE,
      'inspectInvitationLink',
      InspectInvitationLinkResponse,
      preview,
    );
  }

  /**
   * `POST /v1/invitation-links/acceptance`: the caller is a member of the organization of the link,
   * `200` with the organization as the picker lists it. The session does not move to it.
   *
   * @throws {Error} When the request carries no verified session: the guard did not run.
   */
  @Post('acceptance')
  @HttpCode(200)
  @UseGuards(CredentialGuard, RateLimitGuard)
  @CredentialGuard.requires({
    operationId: 'acceptInvitationLink',
    security: [{ sessionCookie: [] }],
    organization: false,
  })
  public async acceptInvitationLink(
    @RequiredBody(ACCEPT_BODY) body: z.output<typeof ACCEPT_BODY>,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof AcceptInvitationLinkResponse>> {
    const session = verifiedSessionOf(request);
    if (session === undefined) {
      throw new Error('POST /v1/invitation-links/acceptance ran without a session.');
    }
    const joined = await relayUpstream(response, ACCEPT_PROBLEMS, () =>
      this.acceptance.execute(session.userId, body.token),
    );
    return conformBody(
      ORGANIZATION_SERVICE,
      'acceptInvitationLink',
      AcceptInvitationLinkResponse,
      joined,
    );
  }
  // #endregion
}
