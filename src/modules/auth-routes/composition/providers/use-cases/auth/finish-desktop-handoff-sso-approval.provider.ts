import type { FactoryProvider } from '@nestjs/common';

import { FinishDesktopHandoffSsoApproval } from '../../../../application/use-cases/commands/auth/finish-desktop-handoff-sso-approval/finish-desktop-handoff-sso-approval.use-case.js';
import type { IdentityAuth } from '../../../../application/ports/outbound/identity/auth/identity-auth.port.js';
import { IDENTITY_AUTH } from '../../../tokens/auth/identity-auth.token.js';

/** Binds `FinishDesktopHandoffSsoApproval` to Identity. */
export const finishDesktopHandoffSsoApprovalProvider: FactoryProvider<FinishDesktopHandoffSsoApproval> =
  {
    provide: FinishDesktopHandoffSsoApproval,
    inject: [IDENTITY_AUTH],
    useFactory: (identity: IdentityAuth): FinishDesktopHandoffSsoApproval =>
      new FinishDesktopHandoffSsoApproval(identity),
  };
