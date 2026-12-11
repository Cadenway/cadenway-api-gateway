import type { SignedIn } from '@cadenway/contracts/types/public/auth';
import { RedeemDesktopHandoffBody } from '@cadenway/contracts/validators/public/auth';
import { Controller, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { z } from 'zod';

import { CredentialGuard } from '../../../../../auth/public/credential/credential-guard.js';
import { CsrfGuard } from '../../../../../auth/public/session/csrf-guard.js';
import { DesktopHandoffRedemptionRateLimitGuard } from '../../../../../rate-limit/public/requests/desktop-handoff-redemption-rate-limit-guard.js';
import { browserClient } from '../../../../../../presentation/http/mappers/browser-client.mapper.js';
import { toRequiredBody } from '../../../../../../presentation/http/mappers/request-body.mapper.js';
import { sessionCookieHeader } from '../../../../../../presentation/http/session/session-cookie.js';
import {
  relayUpstream,
  type AcceptedProblems,
} from '../../../../../../problems/upstream-problem.js';
import type { SessionIssued } from '../../../../application/models/auth/session-issued.model.js';
import { RedeemDesktopHandoff } from '../../../../application/use-cases/commands/auth/redeem-desktop-handoff/redeem-desktop-handoff.use-case.js';
import { toSignedIn } from '../../mappers/auth/sign-in.mapper.js';

/**
 * Client errors of identity-service the redemption answers as they are: the single refusal of a
 * code that cannot open a session, whatever the reason. The gateway validated the body, so an
 * internal `400` is a defect, answered `503 upstream.failed`. The internal HTTP client answers an
 * internal `503` (`organization.unavailable` of a company SSO membership that cannot be verified
 * included) as `503 upstream.unavailable`, one of the codes the contract declares for it.
 */
const REDEMPTION_PROBLEMS: AcceptedProblems = {
  422: ['auth.desktop-handoff-refused'],
};

/**
 * `POST /v1/auth/desktop/handoffs/redemption` of `openapi/public/auth.yaml`: the desktop window
 * redeems a handoff code with its verifier and gets a session of its own.
 *
 * - No session needed (`security: []`): `CsrfGuard` requires an exact allowed `Origin` and
 *   `Content-Type: application/json`, `CredentialGuard` reads neither the cookie nor a bearer
 *   token, and `DesktopHandoffRedemptionRateLimitGuard` admits 10 redemptions per minute per
 *   client address (`429 rate-limit.exceeded` with `Retry-After`). Only these two answer before
 *   the code reaches identity-service, a malformed body aside.
 * - identity-service consumes the code on receipt, whatever the outcome: the call is never
 *   retried. It sees the actor `anonymous` and the address and User-Agent of the desktop window,
 *   whose `CadenwayDesktop/<version>` names the device of the session.
 * - A `200` sets `__Host-cw_session` as a sign-in with `rememberMe` does (`Max-Age` up to
 *   `session.expiresAt`) and answers the user and the session, never the token. Every answer
 *   carries `Cache-Control: private, no-store`, set by the gateway application.
 * - Neither the code, the verifier nor the token is ever logged.
 */
@Controller('v1/auth/desktop/handoffs/redemption')
@UseGuards(CsrfGuard, CredentialGuard, DesktopHandoffRedemptionRateLimitGuard)
export class DesktopHandoffRedemptionController {
  // #region Constructor
  /** Receives the use case of the redemption. */
  public constructor(
    @Inject(RedeemDesktopHandoff) private readonly redeeming: RedeemDesktopHandoff,
  ) {}
  // #endregion

  // #region Methods
  /** Redeems the code and opens the session of the desktop window. */
  @Post()
  @HttpCode(200)
  @CredentialGuard.requires({
    operationId: 'redeemDesktopHandoff',
    security: [],
    organization: false,
  })
  public async redeemDesktopHandoff(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SignedIn> {
    const body = toRequiredBody(request, RedeemDesktopHandoffBody) as z.output<
      typeof RedeemDesktopHandoffBody
    >;
    const issued: SessionIssued = await relayUpstream(response, REDEMPTION_PROBLEMS, () =>
      this.redeeming.execute({
        code: body.code,
        codeVerifier: body.codeVerifier,
        client: browserClient(request),
      }),
    );
    response.setHeader('Set-Cookie', sessionCookieHeader(issued.token, issued.session, new Date()));
    return toSignedIn(issued);
  }
  // #endregion
}
