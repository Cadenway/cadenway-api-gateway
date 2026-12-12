import type {
  DesktopHandoff,
  DesktopHandoffApproval,
  FederatedAuthorization,
} from '@cadenway/contracts/types/public/auth';
import {
  ApproveDesktopHandoffBody,
  FinishDesktopHandoffSsoApprovalBody,
  IssueDesktopHandoffBody,
  StartDesktopHandoffSsoApprovalBody,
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
import type { DesktopHandoffApproval as InternalDesktopHandoffApproval } from '../../../../application/models/auth/desktop-handoff-approval.model.js';
import type { DesktopHandoff as InternalDesktopHandoff } from '../../../../application/models/auth/desktop-handoff.model.js';
import type { SsoReauthenticationFlow } from '../../../../application/models/auth/sso-reauthentication-flow.model.js';
import { ApproveDesktopHandoff } from '../../../../application/use-cases/commands/auth/approve-desktop-handoff/approve-desktop-handoff.use-case.js';
import { FinishDesktopHandoffSsoApproval } from '../../../../application/use-cases/commands/auth/finish-desktop-handoff-sso-approval/finish-desktop-handoff-sso-approval.use-case.js';
import { IssueDesktopHandoff } from '../../../../application/use-cases/commands/auth/issue-desktop-handoff/issue-desktop-handoff.use-case.js';
import { StartDesktopHandoffSsoApproval } from '../../../../application/use-cases/commands/auth/start-desktop-handoff-sso-approval/start-desktop-handoff-sso-approval.use-case.js';

/**
 * Client errors of identity-service the approval answers as they are: those of
 * `POST /v1/auth/reauthentication`, whose checks, attempts and lockouts it shares (`Retry-After`
 * from `details.lockedUntil` for a lockout).
 */
const APPROVAL_PROBLEMS: AcceptedProblems = {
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
 * Client errors of identity-service the SSO approval start answers as they are, those of the start
 * of the SSO re-authentication. The gateway validated the body, so an internal `400` is a defect,
 * answered `503 upstream.failed`.
 */
const SSO_START_PROBLEMS: AcceptedProblems = {
  403: ['auth.reauthentication-required'],
  409: ['auth.sso-reauthentication-superseded'],
  422: ['auth.sso-reauthentication-failed'],
};

/**
 * Client errors of identity-service the SSO approval finish answers as they are, those of the
 * finish of the SSO re-authentication.
 */
const SSO_FINISH_PROBLEMS: AcceptedProblems = {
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
 * Client errors of identity-service the issue answers as they are: no unused approval of the
 * session for the challenge, with the `details.methods` of the account.
 */
const ISSUE_PROBLEMS: AcceptedProblems = {
  403: ['auth.reauthentication-required'],
};

/**
 * The internal `404` code that means the session of the request ended after its introspection:
 * `401 auth.session-expired`. A `404 http.not-found` (the handoff is off) is already
 * `503 upstream.unavailable` from the client of identity-service.
 */
const ENDED_SESSION: readonly string[] = ['session.not-found'];

/** The verified session of a request of this controller; the guard always attaches one. */
function sessionOf(request: Request): RequestSession {
  const session: RequestSession | undefined = verifiedSessionOf(request);
  if (session === undefined) {
    throw new Error('A route of /v1/auth/desktop/handoffs ran without a verified session.');
  }
  return session;
}

/** `503 upstream.unavailable` for identity-service: the SSO approval is not configured. */
function ssoApprovalUnavailable(): ProblemException {
  return publicProblem({
    status: 503,
    code: 'upstream.unavailable',
    details: { service: 'identity-service' },
  });
}

/** The public approval, member by member. */
function toApproval(approval: InternalDesktopHandoffApproval): DesktopHandoffApproval {
  return { approvalId: approval.approvalId, expiresAt: approval.expiresAt };
}

/**
 * The routes of the browser session in the desktop sign-in handoff of `openapi/public/auth.yaml`:
 * the confirmation of the person for one challenge (by proof, or at the company SSO with its
 * start and finish), which records an approval, and the issue of a code with that approval.
 *
 * - Session only, with the guards of the session routes: `CredentialGuard` introspects the cookie
 *   (`401`), applies the cross-site check (`403 auth.csrf-rejected` without an allowed `Origin` and
 *   `Content-Type: application/json`) and answers a personal API token
 *   `403 auth.api-token-not-accepted`; `RateLimitGuard` counts the session.
 * - Every call is made as the user, without an organization, for the session the introspection
 *   returned, never one the request names. identity-service decides every check.
 * - Every answer, errors included, carries `Cache-Control: private, no-store`, set by the gateway
 *   application before any parser. The SSO start sets the SAML browser binding in
 *   `__Host-cw_federated_flow` and clears any previous receipt on success only; the SSO finish
 *   clears `__Host-cw_federated_receipt` on every outcome (see `AuthRoutesModule`).
 * - The issue is never retried: a lost answer may hide a code stored and an approval consumed.
 * - Neither a password, a code, a receipt, a binding nor a handoff code is ever logged.
 */
@Controller('v1/auth/desktop/handoffs')
@UseGuards(CredentialGuard, RateLimitGuard)
export class DesktopHandoffController {
  // #region Constructor
  /** Receives the use cases of the routes and the validated configuration. */
  public constructor(
    @Inject(ApproveDesktopHandoff) private readonly approving: ApproveDesktopHandoff,
    @Inject(StartDesktopHandoffSsoApproval)
    private readonly startingSso: StartDesktopHandoffSsoApproval,
    @Inject(FinishDesktopHandoffSsoApproval)
    private readonly finishingSso: FinishDesktopHandoffSsoApproval,
    @Inject(IssueDesktopHandoff) private readonly issuing: IssueDesktopHandoff,
    @Inject(CONFIG)
    private readonly config: {
      readonly FEDERATED_DESKTOP_APPROVAL_CONTINUATION_URL?: string | undefined;
    },
  ) {}
  // #endregion

  // #region Methods
  /**
   * `POST /v1/auth/desktop/handoffs/approvals`: checks the proof of the person of the session and
   * records an approval for the challenge, which opens no window of recent authentication. The
   * refusals of the re-authentication are answered as they are; a session that ended since its
   * introspection is `401 auth.session-expired`.
   */
  @Post('approvals')
  @HttpCode(200)
  @CredentialGuard.requires({
    operationId: 'approveDesktopHandoff',
    security: [{ sessionCookie: [] }],
    organization: false,
  })
  public async approveDesktopHandoff(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<DesktopHandoffApproval> {
    const body = toRequiredBody(request, ApproveDesktopHandoffBody) as z.output<
      typeof ApproveDesktopHandoffBody
    >;
    const session: RequestSession = sessionOf(request);
    const approval: InternalDesktopHandoffApproval = await relaySessionUpstream(
      response,
      APPROVAL_PROBLEMS,
      () =>
        this.approving.execute({
          sessionId: session.sessionId,
          codeChallenge: body.codeChallenge,
          codeChallengeMethod: body.codeChallengeMethod,
          ...(body.password === undefined ? {} : { password: body.password }),
          ...(body.code === undefined ? {} : { code: body.code }),
          ...(body.emailCode === undefined ? {} : { emailCode: body.emailCode }),
        }),
      ENDED_SESSION,
    );
    return toApproval(approval);
  }

  /**
   * `POST /v1/auth/desktop/handoffs/approvals/sso`: starts the company SSO confirmation of the
   * session for the challenge and returns the URL of the identity provider. A start older than a
   * desktop approval flow of the session answers `409 auth.sso-reauthentication-superseded` and
   * sets or clears no cookie. Fails closed with `503 upstream.unavailable`, before any flow is
   * created, while the desktop approval continuation is not configured.
   */
  @Post('approvals/sso')
  @HttpCode(200)
  @CredentialGuard.requires({
    operationId: 'startDesktopHandoffSsoApproval',
    security: [{ sessionCookie: [] }],
    organization: false,
  })
  public async startDesktopHandoffSsoApproval(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<FederatedAuthorization> {
    const body = toRequiredBody(request, StartDesktopHandoffSsoApprovalBody) as z.output<
      typeof StartDesktopHandoffSsoApprovalBody
    >;
    const session: RequestSession = sessionOf(request);
    if (this.config.FEDERATED_DESKTOP_APPROVAL_CONTINUATION_URL === undefined) {
      throw ssoApprovalUnavailable();
    }
    const flow: SsoReauthenticationFlow = await relaySessionUpstream(
      response,
      SSO_START_PROBLEMS,
      () =>
        this.startingSso.execute({
          sessionId: session.sessionId,
          codeChallenge: body.codeChallenge,
          codeChallengeMethod: body.codeChallengeMethod,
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
   * `POST /v1/auth/desktop/handoffs/approvals/sso/finish`: redeems the receipt of the continuation
   * cookie for this session, with the app code when the browser sent one, and returns the
   * approval. No receipt answers `422 auth.sso-reauthentication-expired` without calling
   * identity-service.
   */
  @Post('approvals/sso/finish')
  @HttpCode(200)
  @CredentialGuard.requires({
    operationId: 'finishDesktopHandoffSsoApproval',
    security: [{ sessionCookie: [] }],
    organization: false,
  })
  public async finishDesktopHandoffSsoApproval(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<DesktopHandoffApproval> {
    response.setHeader('Set-Cookie', CLEARED_FEDERATED_RECEIPT_COOKIE);
    const body = toRequiredBody(request, FinishDesktopHandoffSsoApprovalBody) as z.output<
      typeof FinishDesktopHandoffSsoApprovalBody
    >;
    const session: RequestSession = sessionOf(request);
    const receipt: string | undefined = readFederatedReceipt(request);
    if (receipt === undefined) {
      throw publicProblem({ status: 422, code: 'auth.sso-reauthentication-expired' });
    }
    const approval: InternalDesktopHandoffApproval = await relaySessionUpstream(
      response,
      SSO_FINISH_PROBLEMS,
      () =>
        this.finishingSso.execute({
          sessionId: session.sessionId,
          receipt,
          ...(body.code === undefined ? {} : { code: body.code }),
        }),
      ENDED_SESSION,
    );
    return toApproval(approval);
  }

  /**
   * `POST /v1/auth/desktop/handoffs`: issues a handoff code for the challenge with the approval
   * `approvalId` names, which identity-service consumes. Never retried. Without such an approval,
   * `403 auth.reauthentication-required` with `details.methods`.
   */
  @Post()
  @HttpCode(200)
  @CredentialGuard.requires({
    operationId: 'issueDesktopHandoff',
    security: [{ sessionCookie: [] }],
    organization: false,
  })
  public async issueDesktopHandoff(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<DesktopHandoff> {
    const body = toRequiredBody(request, IssueDesktopHandoffBody) as z.output<
      typeof IssueDesktopHandoffBody
    >;
    const session: RequestSession = sessionOf(request);
    const handoff: InternalDesktopHandoff = await relaySessionUpstream(
      response,
      ISSUE_PROBLEMS,
      () =>
        this.issuing.execute({
          sessionId: session.sessionId,
          codeChallenge: body.codeChallenge,
          codeChallengeMethod: body.codeChallengeMethod,
          ...(body.approvalId === undefined ? {} : { approvalId: body.approvalId }),
        }),
      ENDED_SESSION,
    );
    return { code: handoff.code, expiresAt: handoff.expiresAt };
  }
  // #endregion
}
