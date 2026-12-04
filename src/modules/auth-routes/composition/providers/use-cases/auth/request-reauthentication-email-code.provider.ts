import type { FactoryProvider } from '@nestjs/common';

import { RequestReauthenticationEmailCode } from '../../../../application/use-cases/commands/auth/request-reauthentication-email-code/request-reauthentication-email-code.use-case.js';
import type { IdentityAuth } from '../../../../application/ports/outbound/identity/auth/identity-auth.port.js';
import { IDENTITY_AUTH } from '../../../tokens/auth/identity-auth.token.js';

/** Binds the email code request use case to Identity. */
export const requestReauthenticationEmailCodeProvider: FactoryProvider<RequestReauthenticationEmailCode> =
  {
    provide: RequestReauthenticationEmailCode,
    inject: [IDENTITY_AUTH],
    useFactory: (identity: IdentityAuth): RequestReauthenticationEmailCode =>
      new RequestReauthenticationEmailCode(identity),
  };
