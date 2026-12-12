import type { FactoryProvider } from '@nestjs/common';

import { StartDesktopHandoffSsoApproval } from '../../../../application/use-cases/commands/auth/start-desktop-handoff-sso-approval/start-desktop-handoff-sso-approval.use-case.js';
import type { IdentityAuth } from '../../../../application/ports/outbound/identity/auth/identity-auth.port.js';
import { IDENTITY_AUTH } from '../../../tokens/auth/identity-auth.token.js';

/** Binds `StartDesktopHandoffSsoApproval` to Identity. */
export const startDesktopHandoffSsoApprovalProvider: FactoryProvider<StartDesktopHandoffSsoApproval> =
  {
    provide: StartDesktopHandoffSsoApproval,
    inject: [IDENTITY_AUTH],
    useFactory: (identity: IdentityAuth): StartDesktopHandoffSsoApproval =>
      new StartDesktopHandoffSsoApproval(identity),
  };
