import type {
  RecentAuthentication,
  ReauthenticationEmailCodeSent,
} from '@cadenway/contracts/types/public/auth';
import { ReauthenticateBody } from '@cadenway/contracts/validators/public/auth';
import { ZodValidationPipe } from '@cadenway/nest-common';
import { Body, Controller, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { z } from 'zod';

import { CredentialGuard } from '../../../../../auth/public/credential/credential-guard.js';
import { RateLimitGuard } from '../../../../../rate-limit/public/requests/rate-limit-guard.js';
import {
  verifiedSessionOf,
  type RequestSession,
} from '../../../../../../presentation/http/session/request-session.js';
import {
  relaySessionUpstream,
  type AcceptedProblems,
} from '../../../../../../problems/upstream-problem.js';
import { Reauthenticate } from '../../../../application/use-cases/commands/auth/reauthenticate/reauthenticate.use-case.js';
import { RequestReauthenticationEmailCode } from '../../../../application/use-cases/commands/auth/request-reauthentication-email-code/request-reauthentication-email-code.use-case.js';
import type { RecentAuthentication as InternalRecentAuthentication } from '../../../../application/models/auth/recent-authentication.model.js';

/**
 * Constant REAUTHENTICATION_PROBLEMS
 *
 * @description
 * Client errors of identity-service that `POST /v1/auth/reauthentication` answers as they are:
 * an invalid combination of proofs (`400 request.invalid`); a password for an account with
 * two-step verification (`403 auth.reauthentication-required`, `details.methods`), unchecked and
 * uncounted; a code without an authenticator app (`409 auth.two-step-not-enabled`); a wrong
 * password or code (`PasswordRefused`); invalid or expired email codes; and the lockouts (`AccountLocked`: the
 * one of the password sign-in, or the one of the two-step answers), with `Retry-After` derived
 * from `details.lockedUntil`.
 *
 * @type {AcceptedProblems}
 */
const REAUTHENTICATION_PROBLEMS: AcceptedProblems = {
  400: ['request.invalid'],
  403: ['auth.reauthentication-required'],
  409: ['auth.two-step-not-enabled'],
  422: [
    'auth.password-incorrect',
    'auth.two-step-code-invalid',
    'auth.code-invalid',
    'auth.code-expired',
  ],
  429: ['auth.account-locked', 'auth.two-step-locked'],
};

/**
 * Constant ENDED_SESSION
 *
 * @description
 * The internal `404` code of `POST /internal/v1/sessions/{sessionId}/reauthentication` that means
 * the session of the request ended after its introspection: `401 auth.session-expired`.
 *
 * @type {readonly string[]}
 */
const ENDED_SESSION: readonly string[] = ['session.not-found'];

/**
 * Class ReauthenticationController
 *
 * @description
 * The reauthentication routes of `openapi/public/auth.yaml` need a session, so they are guarded
 * like the other session routes rather than like the flows
 * of `AuthController`. `CredentialGuard` reads the cookie first (`401 auth.session-required`
 * without one, `401 auth.session-expired` once it ended), applies the cross-site check to a cookie
 * request (`403 auth.csrf-rejected` without an exact allowed `Origin` and
 * `Content-Type: application/json`), and answers a personal API token, which needs no `Origin`,
 * `403 auth.api-token-not-accepted`; `RateLimitGuard` counts the session. Every answer carries
 * `Cache-Control: no-store` (see `AuthRoutesModule`). Each proof travels in the body
 * only and is never logged; the gateway sends the proofs the browser sent, and identity-service
 * decides which one the account needs.
 */
@Controller('v1/auth')
@UseGuards(CredentialGuard, RateLimitGuard)
export class ReauthenticationController {
  // #region Properties
  /**
   * Property reauthentication
   *
   * @description
   * Confirms the proofs required of the person of the session.
   *
   * @type {Reauthenticate}
   * @readonly
   */
  private readonly reauthentication: Reauthenticate;

  /** Requests the code for the verified session. */
  private readonly emailCode: RequestReauthenticationEmailCode;
  // #endregion

  // #region Constructor
  /**
   * Constructor
   *
   * @description
   * Receives the use case of the re-authentication.
   *
   * @param {Reauthenticate} reauthentication - Confirms the password or the code in the session.
   * @constructor
   */
  public constructor(
    @Inject(Reauthenticate) reauthentication: Reauthenticate,
    @Inject(RequestReauthenticationEmailCode) emailCode: RequestReauthenticationEmailCode,
  ) {
    this.reauthentication = reauthentication;
    this.emailCode = emailCode;
  }
  // #endregion

  // #region Methods
  /**
   * Method reauthenticate
   *
   * @description
   * `POST /v1/auth/reauthentication`: confirms the required password or codes of the person of the
   * session, which opens the 10-minute window of recent authentication of this session. The
   * session is the one the introspection returned, never one the request names. The refusals of
   * `REAUTHENTICATION_PROBLEMS` are answered as they are, `403 auth.reauthentication-required`
   * with its English title and `details.methods`; a session that ended since its introspection
   * (`404 session.not-found`) is `401 auth.session-expired`.
   *
   * @param {z.output<typeof ReauthenticateBody>} body - The password or codes.
   * @param {Request} request - Request, for its verified session.
   * @param {Response} response - Response, for `Retry-After`.
   * @returns {Promise<RecentAuthentication>} The window of recent authentication.
   * @throws {Error} When the request carries no verified session: the guard did not run.
   */
  @Post('reauthentication')
  @CredentialGuard.requires({
    operationId: 'reauthenticate',
    security: [{ sessionCookie: [] }],
    organization: false,
  })
  @HttpCode(200)
  public async reauthenticate(
    @Body(new ZodValidationPipe(ReauthenticateBody)) body: z.output<typeof ReauthenticateBody>,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<RecentAuthentication> {
    const session: RequestSession | undefined = verifiedSessionOf(request);
    if (session === undefined) {
      throw new Error('POST /v1/auth/reauthentication ran without a verified session.');
    }
    const recent: InternalRecentAuthentication = await relaySessionUpstream(
      response,
      REAUTHENTICATION_PROBLEMS,
      () =>
        this.reauthentication.execute({
          sessionId: session.sessionId,
          ...(body.password === undefined ? {} : { password: body.password }),
          ...(body.code === undefined ? {} : { code: body.code }),
          ...(body.emailCode === undefined ? {} : { emailCode: body.emailCode }),
        }),
      ENDED_SESSION,
    );
    return { authenticatedAt: recent.authenticatedAt, expiresAt: recent.expiresAt };
  }

  /** Sends a code to the account address selected by Identity for the verified session. */
  @Post('reauthentication/email-code')
  @CredentialGuard.requires({
    operationId: 'requestReauthenticationEmailCode',
    security: [{ sessionCookie: [] }],
    organization: false,
    allowBodylessPost: true,
  })
  @HttpCode(202)
  public async requestEmailCode(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ReauthenticationEmailCodeSent> {
    const session: RequestSession | undefined = verifiedSessionOf(request);
    if (session === undefined) {
      throw new Error('POST /v1/auth/reauthentication/email-code ran without a verified session.');
    }
    const sent = await relaySessionUpstream(
      response,
      {
        400: ['request.invalid'],
        403: ['auth.reauthentication-required'],
        429: ['auth.code-throttled'],
      },
      () => this.emailCode.execute(session.sessionId),
      ENDED_SESSION,
    );
    return {
      email: sent.email,
      expiresAt: sent.expiresAt,
      resendAvailableAt: sent.resendAvailableAt,
    };
  }
  // #endregion
}
