import type { FactoryProvider } from '@nestjs/common';

import { IssueDesktopHandoff } from '../../../../application/use-cases/commands/auth/issue-desktop-handoff/issue-desktop-handoff.use-case.js';
import type { IdentityAuth } from '../../../../application/ports/outbound/identity/auth/identity-auth.port.js';
import { IDENTITY_AUTH } from '../../../tokens/auth/identity-auth.token.js';

/** Binds `IssueDesktopHandoff` to Identity. */
export const issueDesktopHandoffProvider: FactoryProvider<IssueDesktopHandoff> = {
  provide: IssueDesktopHandoff,
  inject: [IDENTITY_AUTH],
  useFactory: (identity: IdentityAuth): IssueDesktopHandoff => new IssueDesktopHandoff(identity),
};
