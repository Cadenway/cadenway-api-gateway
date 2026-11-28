import type { FactoryProvider } from '@nestjs/common';

import { IdentityServiceClient } from '../../../../../../clients/identity-service.client.js';
import type { IdentityStatusMessages } from '../../../../application/ports/outbound/identity/status-message/identity-status-messages.port.js';
import { IDENTITY_STATUS_MESSAGES } from '../../../tokens/status-message/identity-status-messages.token.js';
import { createIdentityStatusMessagesAdapter } from '../../../../infrastructure/adapters/identity/identity-status-messages.adapter.js';

/**
 * Constant identityStatusMessagesProvider
 *
 * @description
 * Owns the outbound status message port binding for this capability.
 *
 * @type {FactoryProvider<IdentityStatusMessages>}
 */
export const identityStatusMessagesProvider: FactoryProvider<IdentityStatusMessages> = {
  provide: IDENTITY_STATUS_MESSAGES,
  inject: [IdentityServiceClient],
  useFactory: createIdentityStatusMessagesAdapter,
};
