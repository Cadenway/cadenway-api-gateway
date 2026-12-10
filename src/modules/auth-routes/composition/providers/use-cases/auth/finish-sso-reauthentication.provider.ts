import type { FactoryProvider } from '@nestjs/common';

import { FinishSsoReauthentication } from '../../../../application/use-cases/commands/auth/finish-sso-reauthentication/finish-sso-reauthentication.use-case.js';
import type { IdentityAuth } from '../../../../application/ports/outbound/identity/auth/identity-auth.port.js';
import { IDENTITY_AUTH } from '../../../tokens/auth/identity-auth.token.js';

/** Binds the finish of the SSO re-authentication to Identity. */
export const finishSsoReauthenticationProvider: FactoryProvider<FinishSsoReauthentication> = {
  provide: FinishSsoReauthentication,
  inject: [IDENTITY_AUTH],
  useFactory: (identity: IdentityAuth): FinishSsoReauthentication =>
    new FinishSsoReauthentication(identity),
};
