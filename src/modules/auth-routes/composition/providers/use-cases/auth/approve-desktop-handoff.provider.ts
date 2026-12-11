import type { FactoryProvider } from '@nestjs/common';

import { ApproveDesktopHandoff } from '../../../../application/use-cases/commands/auth/approve-desktop-handoff/approve-desktop-handoff.use-case.js';
import type { IdentityAuth } from '../../../../application/ports/outbound/identity/auth/identity-auth.port.js';
import { IDENTITY_AUTH } from '../../../tokens/auth/identity-auth.token.js';

/** Binds `ApproveDesktopHandoff` to Identity. */
export const approveDesktopHandoffProvider: FactoryProvider<ApproveDesktopHandoff> = {
  provide: ApproveDesktopHandoff,
  inject: [IDENTITY_AUTH],
  useFactory: (identity: IdentityAuth): ApproveDesktopHandoff =>
    new ApproveDesktopHandoff(identity),
};
