import { Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import type { Request, Response } from 'express';

import { anonymousRateLimitExceededProblem } from '../../../../../../problems/credential-problems.js';
import { toClientAddress } from '../../../../../../presentation/http/mappers/client-address.mapper.js';
import { CountDesktopHandoffRedemption } from '../../../../application/use-cases/commands/addresses/count-desktop-handoff-redemption/count-desktop-handoff-redemption.use-case.js';

/**
 * Admits at most 10 redemptions of a desktop handoff code per minute from one client address.
 * Beyond, `429 rate-limit.exceeded` with `Retry-After`, before the body is read: the code never
 * reaches identity-service, so the page may send it again after the delay.
 */
@Injectable()
export class DesktopHandoffRedemptionRateLimitGuard implements CanActivate {
  // #region Constructor
  /** Receives the count of the redemptions. */
  public constructor(
    @Inject(CountDesktopHandoffRedemption) private readonly counter: CountDesktopHandoffRedemption,
  ) {}
  // #endregion

  // #region Methods
  /** Counts the redemption on its client address. */
  public async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const allowance = await this.counter.execute(toClientAddress(request));
    if (!allowance.allowed) {
      context
        .switchToHttp()
        .getResponse<Response>()
        .setHeader('Retry-After', String(allowance.retryAfterSeconds));
      throw anonymousRateLimitExceededProblem();
    }
    return true;
  }
  // #endregion
}
