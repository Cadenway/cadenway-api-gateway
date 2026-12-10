import type {
  FederatedAuthorization,
  RecentAuthentication,
} from '@cadenway/contracts/types/public/auth';
import {
  FinishSsoReauthenticationBody,
  StartSsoReauthenticationBody,
} from '@cadenway/contracts/validators/public/auth';
import { CONFIG, type ProblemException } from '@cadenway/nest-common';
import { Controller, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { z } from 'zod';

import { CredentialGuard } from '../../../../../auth/public/credential/credential-guard.js';
import { RateLimitGuard } from '../../../../../rate-limit/public/requests/rate-limit-guard.js';
import { toRequiredBody } from '../../../../../../presentation/http/mappers/request-body.mapper.js';
import {
  CLEARED_FEDERATED_RECEIPT_COOKIE,
  federatedFlowCookie,
  readFederatedReceipt,
} from '../../../../../../presentation/http/session/federated-cookies.js';
import {
  verifiedSessionOf,
  type RequestSession,
} from '../../../../../../presentation/http/session/request-session.js';
import { publicProblem } from '../../../../../../problems/public-problem.js';
import {
  relaySessionUpstream,
  type AcceptedProblems,
} from '../../../../../../problems/upstream-problem.js';
import type { RecentAuthentication as InternalRecentAuthentication } from '../../../../application/models/auth/recent-authentication.model.js';
import type { SsoReauthenticationFlow } from '../../../../application/models/auth/sso-reauthentication-flow.model.js';
import { FinishSsoReauthentication } from '../../../../application/use-cases/commands/auth/finish-sso-reauthentication/finish-sso-reauthentication.use-case.js';
import { StartSsoReauthentication } from '../../../../application/use-cases/commands/auth/start-sso-reauthentication/start-sso-reauthentication.use-case.js';

/**
 * Client errors of identity-service the start answers as they are: an account that does not
 * confirm at its company SSO, with its `details.methods`, a start older than a flow of the session
 * that has not expired, which replaces nothing, and an account whose SAML links all failed the
 * membership check of organization-service, which starts no flow. The internal call carries the
 * body the gateway validated, so an internal `400` is a defect, answered `503 upstream.failed`.
 */
const START_PROBLEMS: AcceptedProblems = {
  403: ['auth.reauthentication-required'],
  409: ['auth.sso-reauthentication-superseded'],
  422: ['auth.sso-reauthentication-failed'],
};

/**
 * Client errors of identity-service the finish answers as they are, in the order identity-service
 * checks them: the receipt, the assertion and the SAML link, the methods of the account, then the
 * app code with its attempts left and its lockout (`Retry-After` from `details.lockedUntil`). The
 * gateway validated the body, so an internal `400` is a defect, answered `503 upstream.failed`.
 */
const FINISH_PROBLEMS: AcceptedProblems = {
  403: ['auth.reauthentication-required'],
  409: ['auth.two-step-not-enabled'],
  422: [
    'auth.sso-reauthentication-expired',
    'auth.sso-reauthentication-failed',
    'auth.two-step-code-invalid',
  ],
  429: ['auth.two-step-locked'],
};

/**
 * The internal `404` code that means the session of the request ended after its introspection:
 * `401 auth.session-expired`. The public operations declare no `404`.
 */
const ENDED_SESSION: readonly string[] = ['session.not-found'];

/** The verified session of a request of this controller; the guard always attaches one. */
function sessionOf(request: Request): RequestSession {
  const session: RequestSession | undefined = verifiedSessionOf(request);
  if (session === undefined) {
    throw new Error('A route of /v1/auth/reauthentication/sso ran without a verified session.');
  }
  return session;
}

/** `503 upstream.unavailable` for identity-service: the re-authentication is not configured. */
function reauthenticationUnavailable(): ProblemException {
  return publicProblem({
    status: 503,
    code: 'upstream.unavailable',
    details: { service: 'identity-service' },
  });
}

/**
 * The re-authentication of the session at the company SSO of `openapi/public/auth.yaml`: the
 * start, which sends the browser to the SAML identity provider, and the finish, which redeems the
 * receipt the shared SAML callback set after the redirect to
 * `FEDERATED_REAUTHENTICATION_CONTINUATION_URL`.
 *
 * - Session only, with the guards of the session routes: `CredentialGuard` introspects the cookie
 *   (`401`), applies the cross-site check (`403 auth.csrf-rejected` without an allowed `Origin` and
 *   `Content-Type: application/json`) and answers a personal API token
 *   `403 auth.api-token-not-accepted`; `RateLimitGuard` counts the session.
 * - Every call is made as the user, without an organization, for the session the introspection
 *   returned, never one the request names. identity-service decides everything: the SAML link, its
 *   membership, the methods of the account and the app code.
 * - Every answer, errors included, carries `Cache-Control: private, no-store`, set by the gateway
 *   application before any parser. The start sets the SAML browser binding in
 *   `__Host-cw_federated_flow` (`SameSite=None`) and clears any previous receipt on success only:
 *   a refused start sets and clears no cookie. The finish clears `__Host-cw_federated_receipt` on
 *   every outcome (see `AuthRoutesModule`). Neither the binding, the receipt nor the code is ever
 *   copied into JSON or logged.
 */
@Controller('v1/auth/reauthentication/sso')
@UseGuards(CredentialGuard, RateLimitGuard)
export class SsoReauthenticationController {
  // #region Constructor
  /** Receives the use cases of the routes and the validated configuration. */
  public constructor(
    @Inject(StartSsoReauthentication) private readonly starting: StartSsoReauthentication,
    @Inject(FinishSsoReauthentication) private readonly finishing: FinishSsoReauthentication,
    @Inject(CONFIG)
    private readonly config: {
      readonly FEDERATED_REAUTHENTICATION_CONTINUATION_URL?: string | undefined;
    },
  ) {}
  // #endregion

  // #region Methods
  /**
   * `POST /v1/auth/reauthentication/sso`: starts the flow of the session, with the
   * `attemptSequence` of the body when it has one, and returns the URL of the identity provider.
   * A start older than a flow of the session that has not expired answers
   * `409 auth.sso-reauthentication-superseded` and sets or clears no cookie. Fails closed with `503 upstream.unavailable`, before any flow is
   * created, while the re-authentication continuation is not configured.
   */
  @Post()
  @HttpCode(200)
  @CredentialGuard.requires({
    operationId: 'startSsoReauthentication',
    security: [{ sessionCookie: [] }],
    organization: false,
  })
  public async startSsoReauthentication(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<FederatedAuthorization> {
    const body = toRequiredBody(request, StartSsoReauthenticationBody) as z.output<
      typeof StartSsoReauthenticationBody
    >;
    const session: RequestSession = sessionOf(request);
    if (this.config.FEDERATED_REAUTHENTICATION_CONTINUATION_URL === undefined) {
      throw reauthenticationUnavailable();
    }
    const flow: SsoReauthenticationFlow = await relaySessionUpstream(
      response,
      START_PROBLEMS,
      () =>
        this.starting.execute({
          sessionId: session.sessionId,
          ...(body.attemptSequence === undefined ? {} : { attemptSequence: body.attemptSequence }),
        }),
      ENDED_SESSION,
    );
    response.setHeader('Set-Cookie', [
      federatedFlowCookie(flow.browserBinding, flow.expiresAt, 'saml'),
      CLEARED_FEDERATED_RECEIPT_COOKIE,
    ]);
    return { authorizationUrl: flow.authorizationUrl };
  }

  /**
   * `POST /v1/auth/reauthentication/sso/finish`: redeems the receipt of the continuation cookie
   * for this session, with the app code when the browser sent one, and returns the window of
   * recent authentication. No receipt answers `422 auth.sso-reauthentication-expired` without
   * calling identity-service.
   */
  @Post('finish')
  @HttpCode(200)
  @CredentialGuard.requires({
    operationId: 'finishSsoReauthentication',
    security: [{ sessionCookie: [] }],
    organization: false,
  })
  public async finishSsoReauthentication(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<RecentAuthentication> {
    response.setHeader('Set-Cookie', CLEARED_FEDERATED_RECEIPT_COOKIE);
    const body = toRequiredBody(request, FinishSsoReauthenticationBody) as z.output<
      typeof FinishSsoReauthenticationBody
    >;
    const session: RequestSession = sessionOf(request);
    const receipt: string | undefined = readFederatedReceipt(request);
    if (receipt === undefined) {
      throw publicProblem({ status: 422, code: 'auth.sso-reauthentication-expired' });
    }
    const recent: InternalRecentAuthentication = await relaySessionUpstream(
      response,
      FINISH_PROBLEMS,
      () =>
        this.finishing.execute({
          sessionId: session.sessionId,
          receipt,
          ...(body.code === undefined ? {} : { code: body.code }),
        }),
      ENDED_SESSION,
    );
    return { authenticatedAt: recent.authenticatedAt, expiresAt: recent.expiresAt };
  }
  // #endregion
}
