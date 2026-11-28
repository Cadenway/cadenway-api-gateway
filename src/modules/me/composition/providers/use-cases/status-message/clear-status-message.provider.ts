import type { FactoryProvider } from '@nestjs/common';

import { ClearStatusMessage } from '../../../../application/use-cases/commands/status-message/clear-status-message/clear-status-message.use-case.js';
import type { IdentityStatusMessages } from '../../../../application/ports/outbound/identity/status-message/identity-status-messages.port.js';
import { IDENTITY_STATUS_MESSAGES } from '../../../tokens/status-message/identity-status-messages.token.js';

/**
 * Constant clearStatusMessageProvider
 *
 * @description
 * Binds the plain use case to the Identity status message port in its owning module.
 *
 * @type {FactoryProvider<ClearStatusMessage>}
 */
export const clearStatusMessageProvider: FactoryProvider<ClearStatusMessage> = {
  provide: ClearStatusMessage,
  inject: [IDENTITY_STATUS_MESSAGES],
  useFactory: (identity: IdentityStatusMessages): ClearStatusMessage =>
    new ClearStatusMessage(identity),
};
