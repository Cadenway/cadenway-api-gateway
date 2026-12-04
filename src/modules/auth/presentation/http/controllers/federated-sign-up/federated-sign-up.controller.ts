import type {
  EnabledSignInProviders,
  FederatedAuthorization,
} from '@cadenway/contracts/types/public/auth';
import { StartFederatedSignUpBody } from '@cadenway/contracts/validators/public/auth';
import { CONFIG } from '@cadenway/nest-common';
import { Controller, Get, HttpCode, Inject, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import type { z } from 'zod';

import { RequiredBody } from '../../../../../../presentation/http/mappers/request-body.mapper.js';
import {
  CLEARED_FEDERATED_RECEIPT_COOKIE,
  federatedFlowCookie,
} from '../../../../../../presentation/http/session/federated-cookies.js';
import { publicProblem } from '../../../../../../problems/public-problem.js';
import { isUpstreamProblem, relayUpstream } from '../../../../../../problems/upstream-problem.js';
import { RateLimitGuard } from '../../../../../rate-limit/public/requests/rate-limit-guard.js';
import { StartFederatedSignUp } from '../../../../application/use-cases/commands/federated-sign-in/start-federated-sign-up/start-federated-sign-up.use-case.js';
import { ListEnabledSignUpProviders } from '../../../../application/use-cases/queries/federated-sign-in/list-enabled-sign-up-providers/list-enabled-sign-up-providers.use-case.js';
import { CredentialGuard } from '../../guards/credential/credential.guard.js';
import { CsrfGuard } from '../../guards/session/csrf.guard.js';

/** Public browser-bound GitHub registration routes. */
@Controller('v1/auth/sign-up')
export class FederatedSignUpController {
  // #region Constructor
  /** Receives the provider query, start command and continuation configuration. */
  public constructor(
    @Inject(ListEnabledSignUpProviders) private readonly listing: ListEnabledSignUpProviders,
    @Inject(StartFederatedSignUp) private readonly startSignUp: StartFederatedSignUp,
    @Inject(CONFIG)
    private readonly config: { readonly FEDERATED_CONTINUATION_URL?: string | undefined },
  ) {}
  // #endregion

  // #region Methods
  /** Lists providers enabled for registration. */
  @Get('providers')
  @UseGuards(CredentialGuard, RateLimitGuard)
  @CredentialGuard.requires({
    operationId: 'listEnabledSignUpProviders',
    security: [],
    organization: false,
  })
  public async list(
    @Res({ passthrough: true }) response: Response,
  ): Promise<EnabledSignInProviders> {
    if (this.config.FEDERATED_CONTINUATION_URL === undefined) {
      throw publicProblem({
        status: 503,
        code: 'upstream.unavailable',
        details: { service: 'identity-service' },
      });
    }
    const result = await relayUpstream(response, {}, () => this.listing.execute());
    return { providers: result.providers.map(({ provider }) => ({ provider })) };
  }

  /** Starts a registration and binds its OAuth response to this browser. */
  @Post('federated/start')
  @UseGuards(CsrfGuard, CredentialGuard, RateLimitGuard)
  @CredentialGuard.requires({
    operationId: 'startFederatedSignUp',
    security: [],
    organization: false,
  })
  @HttpCode(200)
  public async start(
    @RequiredBody(StartFederatedSignUpBody) body: z.output<typeof StartFederatedSignUpBody>,
    @Res({ passthrough: true }) response: Response,
  ): Promise<FederatedAuthorization> {
    if (this.config.FEDERATED_CONTINUATION_URL === undefined) {
      throw publicProblem({
        status: 503,
        code: 'upstream.unavailable',
        details: { service: 'identity-service' },
      });
    }
    let flow;
    try {
      flow = await relayUpstream(response, { 422: ['auth.federated-sign-in-refused'] }, () =>
        this.startSignUp.execute(body),
      );
    } catch (error) {
      if (isUpstreamProblem(error, 503, 'auth.federated-unavailable')) {
        throw publicProblem({
          status: 503,
          code: 'upstream.unavailable',
          details: { service: 'identity-service' },
        });
      }
      throw error;
    }
    response.setHeader('Set-Cookie', [
      federatedFlowCookie(flow.browserBinding, flow.expiresAt, 'oauth'),
      CLEARED_FEDERATED_RECEIPT_COOKIE,
    ]);
    return { authorizationUrl: flow.authorizationUrl };
  }
  // #endregion
}
