import type { FactoryProvider } from '@nestjs/common';

import { RedeemDesktopHandoff } from '../../../../application/use-cases/commands/auth/redeem-desktop-handoff/redeem-desktop-handoff.use-case.js';
import type { IdentityAuth } from '../../../../application/ports/outbound/identity/auth/identity-auth.port.js';
import { IDENTITY_AUTH } from '../../../tokens/auth/identity-auth.token.js';

/** Binds `RedeemDesktopHandoff` to Identity. */
export const redeemDesktopHandoffProvider: FactoryProvider<RedeemDesktopHandoff> = {
  provide: RedeemDesktopHandoff,
  inject: [IDENTITY_AUTH],
  useFactory: (identity: IdentityAuth): RedeemDesktopHandoff => new RedeemDesktopHandoff(identity),
};
