import type { FactoryProvider } from '@nestjs/common';

import { GetStatusMessage } from '../../../../application/use-cases/queries/status-message/get-status-message/get-status-message.use-case.js';
import type { IdentityStatusMessages } from '../../../../application/ports/outbound/identity/status-message/identity-status-messages.port.js';
import { IDENTITY_STATUS_MESSAGES } from '../../../tokens/status-message/identity-status-messages.token.js';

/**
 * Constant getStatusMessageProvider
 *
 * @description
 * Binds the plain use case to the Identity status message port in its owning module.
 *
 * @type {FactoryProvider<GetStatusMessage>}
 */
export const getStatusMessageProvider: FactoryProvider<GetStatusMessage> = {
  provide: GetStatusMessage,
  inject: [IDENTITY_STATUS_MESSAGES],
  useFactory: (identity: IdentityStatusMessages): GetStatusMessage =>
    new GetStatusMessage(identity),
};
