import type { EnabledSignInProviders } from '@cadenway/contracts/types/public/auth';
import { Controller, Get, Inject, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';

import { relayUpstream } from '../../../../../../problems/upstream-problem.js';
import { CredentialGuard } from '../../../../../auth/public/credential/credential-guard.js';
import { RateLimitGuard } from '../../../../../rate-limit/public/requests/rate-limit-guard.js';
import { ListEnabledSignInProviders } from '../../../../application/use-cases/queries/sign-in-providers/list-enabled-sign-in-providers/list-enabled-sign-in-providers.use-case.js';
import { toEnabledSignInProviders } from '../../mappers/sign-in-providers/sign-in-providers.mapper.js';

/**
 * `GET /v1/auth/sign-in-providers` of the tag `sign-in-providers`: the social providers this
 * deployment configures, for the provider buttons of the sign-in screen and the "Associer" of the
 * account. No credential (`security: []`): the guard reads neither the cookie nor a bearer token,
 * and the request counts against the limit of its client address. No organization, so never a
 * member activity request. identity-service answers no client error here: while it does not serve
 * the route yet, the answer is `503 upstream.unavailable` with `Retry-After`. Every answer carries
 * `Cache-Control: no-store` (see `SignInProvidersModule`).
 */
@Controller('v1/auth/sign-in-providers')
@UseGuards(CredentialGuard, RateLimitGuard)
export class EnabledSignInProvidersController {
  // #region Constructor
  /** Receives the use case of the route. */
  public constructor(
    @Inject(ListEnabledSignInProviders) private readonly listing: ListEnabledSignInProviders,
  ) {}
  // #endregion

  // #region Methods
  /** Lists the configured providers, in the order the screens show them; possibly none. */
  @Get()
  @CredentialGuard.requires({
    operationId: 'listEnabledSignInProviders',
    security: [],
    organization: false,
  })
  public async listEnabledSignInProviders(
    @Res({ passthrough: true }) response: Response,
  ): Promise<EnabledSignInProviders> {
    return toEnabledSignInProviders(
      await relayUpstream(response, {}, () => this.listing.execute()),
    );
  }
  // #endregion
}
