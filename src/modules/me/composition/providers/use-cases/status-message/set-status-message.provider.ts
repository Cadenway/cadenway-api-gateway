import type { FactoryProvider } from '@nestjs/common';

import { SetStatusMessage } from '../../../../application/use-cases/commands/status-message/set-status-message/set-status-message.use-case.js';
import type { IdentityStatusMessages } from '../../../../application/ports/outbound/identity/status-message/identity-status-messages.port.js';
import { IDENTITY_STATUS_MESSAGES } from '../../../tokens/status-message/identity-status-messages.token.js';

/**
 * Constant setStatusMessageProvider
 *
 * @description
 * Binds the plain use case to the Identity status message port in its owning module.
 *
 * @type {FactoryProvider<SetStatusMessage>}
 */
export const setStatusMessageProvider: FactoryProvider<SetStatusMessage> = {
  provide: SetStatusMessage,
  inject: [IDENTITY_STATUS_MESSAGES],
  useFactory: (identity: IdentityStatusMessages): SetStatusMessage =>
    new SetStatusMessage(identity),
};
