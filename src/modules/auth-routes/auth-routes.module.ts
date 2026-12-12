import { Module, RequestMethod, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

import { AuthModule } from '../auth/auth.module.js';
import { ClientsModule } from '../../clients/clients.module.js';
import { RateLimitModule } from '../rate-limit/rate-limit.module.js';
import { identityAuthProvider } from './composition/providers/adapters/auth/identity-auth.provider.js';

import { noStore } from '../../presentation/http/middleware/no-store.middleware.js';
import { CLEARED_FEDERATED_RECEIPT_COOKIE } from '../../presentation/http/session/federated-cookies.js';
import { AuthController } from './presentation/http/controllers/auth/auth.controller.js';
import { ReauthenticationController } from './presentation/http/controllers/reauthentication/reauthentication.controller.js';
import { SignInChallengeController } from './presentation/http/controllers/sign-in-challenge/sign-in-challenge.controller.js';
import { SsoReauthenticationController } from './presentation/http/controllers/sso-reauthentication/sso-reauthentication.controller.js';
import { DesktopHandoffController } from './presentation/http/controllers/desktop-handoff/desktop-handoff.controller.js';
import { DesktopHandoffRedemptionController } from './presentation/http/controllers/desktop-handoff/desktop-handoff-redemption.controller.js';

import { discoverSignInMethodsProvider } from './composition/providers/use-cases/auth/discover-sign-in-methods.provider.js';
import { signUpProvider } from './composition/providers/use-cases/auth/sign-up.provider.js';
import { resendSignUpCodeProvider } from './composition/providers/use-cases/auth/resend-sign-up-code.provider.js';
import { verifySignUpProvider } from './composition/providers/use-cases/auth/verify-sign-up.provider.js';
import { signInWithPasswordProvider } from './composition/providers/use-cases/auth/sign-in-with-password.provider.js';
import { requestSignInCodeProvider } from './composition/providers/use-cases/auth/request-sign-in-code.provider.js';
import { signInWithCodeProvider } from './composition/providers/use-cases/auth/sign-in-with-code.provider.js';
import { signOutProvider } from './composition/providers/use-cases/auth/sign-out.provider.js';
import { requestPasswordResetProvider } from './composition/providers/use-cases/auth/request-password-reset.provider.js';
import { inspectPasswordResetLinkProvider } from './composition/providers/use-cases/auth/inspect-password-reset-link.provider.js';
import { confirmPasswordResetProvider } from './composition/providers/use-cases/auth/confirm-password-reset.provider.js';
import { reauthenticateProvider } from './composition/providers/use-cases/auth/reauthenticate.provider.js';
import { requestReauthenticationEmailCodeProvider } from './composition/providers/use-cases/auth/request-reauthentication-email-code.provider.js';
import { startSsoReauthenticationProvider } from './composition/providers/use-cases/auth/start-sso-reauthentication.provider.js';
import { finishSsoReauthenticationProvider } from './composition/providers/use-cases/auth/finish-sso-reauthentication.provider.js';
import { approveDesktopHandoffProvider } from './composition/providers/use-cases/auth/approve-desktop-handoff.provider.js';
import { startDesktopHandoffSsoApprovalProvider } from './composition/providers/use-cases/auth/start-desktop-handoff-sso-approval.provider.js';
import { finishDesktopHandoffSsoApprovalProvider } from './composition/providers/use-cases/auth/finish-desktop-handoff-sso-approval.provider.js';
import { issueDesktopHandoffProvider } from './composition/providers/use-cases/auth/issue-desktop-handoff.provider.js';
import { redeemDesktopHandoffProvider } from './composition/providers/use-cases/auth/redeem-desktop-handoff.provider.js';
import { inspectSignInChallengeProvider } from './composition/providers/use-cases/auth/inspect-sign-in-challenge.provider.js';
import { answerSignInChallengeWithAuthenticatorAppProvider } from './composition/providers/use-cases/auth/answer-sign-in-challenge-with-authenticator-app.provider.js';
import { answerSignInChallengeWithBackupCodeProvider } from './composition/providers/use-cases/auth/answer-sign-in-challenge-with-backup-code.provider.js';
import { getSignInChallengeSecurityKeyOptionsProvider } from './composition/providers/use-cases/auth/get-sign-in-challenge-security-key-options.provider.js';
import { answerSignInChallengeWithSecurityKeyProvider } from './composition/providers/use-cases/auth/answer-sign-in-challenge-with-security-key.provider.js';

/**
 * The start and finish of the re-authentication at the company SSO, whose answers are
 * `private, no-store` (set by the gateway application).
 */
const SSO_REAUTHENTICATION_ROUTES = [
  { path: 'v1/auth/reauthentication/sso', method: RequestMethod.POST },
  { path: 'v1/auth/reauthentication/sso/finish', method: RequestMethod.POST },
] as const;

/**
 * The finish of the company SSO approval of a desktop sign-in, which clears the receipt on every
 * outcome. The desktop handoff routes are all `private, no-store` (set by the gateway application),
 * so `noStore` never applies to them.
 */
const DESKTOP_HANDOFF_SSO_FINISH_ROUTE = {
  path: 'v1/auth/desktop/handoffs/approvals/sso/finish',
  method: RequestMethod.POST,
} as const;

/** Expires the federated receipt cookie before the guards, so that every outcome clears it. */
function clearFederatedReceipt(_request: Request, response: Response, next: NextFunction): void {
  response.setHeader('Set-Cookie', CLEARED_FEDERATED_RECEIPT_COOKIE);
  next();
}

/**
 * Class AuthRoutesModule
 *
 * @description
 * The routes of `openapi/public/auth.yaml` under `/v1/auth`: sign-up, sign-in and its two-step
 * challenge, sign-out, password reset, re-authentication and the desktop sign-in handoff. Every
 * answer, errors included, carries `Cache-Control: no-store`, but those of the re-authentication at
 * the company SSO and of the desktop handoff, which carry `private, no-store` set by the gateway
 * application before any parser. The two SSO finishes expire the receipt cookie before their
 * guards, so a refused request clears it too.
 * The capability owns its Identity port and imports the shared authentication and rate-limit
 * guards.
 */
@Module({
  imports: [AuthModule, RateLimitModule, ClientsModule],
  providers: [
    identityAuthProvider,
    discoverSignInMethodsProvider,
    signUpProvider,
    resendSignUpCodeProvider,
    verifySignUpProvider,
    signInWithPasswordProvider,
    requestSignInCodeProvider,
    signInWithCodeProvider,
    signOutProvider,
    requestPasswordResetProvider,
    inspectPasswordResetLinkProvider,
    confirmPasswordResetProvider,
    reauthenticateProvider,
    requestReauthenticationEmailCodeProvider,
    startSsoReauthenticationProvider,
    finishSsoReauthenticationProvider,
    approveDesktopHandoffProvider,
    startDesktopHandoffSsoApprovalProvider,
    finishDesktopHandoffSsoApprovalProvider,
    issueDesktopHandoffProvider,
    redeemDesktopHandoffProvider,
    inspectSignInChallengeProvider,
    answerSignInChallengeWithAuthenticatorAppProvider,
    answerSignInChallengeWithBackupCodeProvider,
    getSignInChallengeSecurityKeyOptionsProvider,
    answerSignInChallengeWithSecurityKeyProvider,
  ],
  controllers: [
    AuthController,
    SignInChallengeController,
    ReauthenticationController,
    SsoReauthenticationController,
    DesktopHandoffController,
    DesktopHandoffRedemptionController,
  ],
})
export class AuthRoutesModule implements NestModule {
  // #region Methods
  /**
   * Method configure
   *
   * @description
   * Applies `noStore` to the routes of the module but the SSO re-authentication and desktop
   * handoff ones, before their guards, and clears the receipt on the two SSO finishes.
   *
   * @param {MiddlewareConsumer} consumer - Middleware registry of NestJS.
   */
  public configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(noStore)
      .exclude(...SSO_REAUTHENTICATION_ROUTES)
      .forRoutes(
        AuthController,
        SignInChallengeController,
        ReauthenticationController,
        SsoReauthenticationController,
      );
    consumer
      .apply(clearFederatedReceipt)
      .forRoutes(SSO_REAUTHENTICATION_ROUTES[1], DESKTOP_HANDOFF_SSO_FINISH_ROUTE);
  }
  // #endregion
}
