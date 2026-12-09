import type { FactoryProvider } from '@nestjs/common';

import { StartSsoReauthentication } from '../../../../application/use-cases/commands/auth/start-sso-reauthentication/start-sso-reauthentication.use-case.js';
import type { IdentityAuth } from '../../../../application/ports/outbound/identity/auth/identity-auth.port.js';
import { IDENTITY_AUTH } from '../../../tokens/auth/identity-auth.token.js';

/** Binds the start of the SSO re-authentication to Identity. */
export const startSsoReauthenticationProvider: FactoryProvider<StartSsoReauthentication> = {
  provide: StartSsoReauthentication,
  inject: [IDENTITY_AUTH],
  useFactory: (identity: IdentityAuth): StartSsoReauthentication =>
    new StartSsoReauthentication(identity),
};
