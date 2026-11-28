import type { CurrentStatusMessage } from '@cadenway/contracts/types/public/auth';

import type { CurrentStatusMessage as InternalCurrentStatusMessage } from '../../../../application/models/status-message/current-status-message.model.js';

/**
 * Function toCurrentStatusMessage
 *
 * @description
 * Maps the status message identity-service answered to `CurrentStatusMessage` of
 * `openapi/public/auth.yaml`, member by member: a member identity-service adds later never
 * reaches the browser before the public contract declares it. `version` also becomes the `ETag`
 * of the answer, through the `EtagInterceptor` of `@cadenway/nest-common`.
 *
 * @param {InternalCurrentStatusMessage} current - The message and its version.
 * @returns {CurrentStatusMessage} The public representation.
 */
export function toCurrentStatusMessage(
  current: InternalCurrentStatusMessage,
): CurrentStatusMessage {
  const message = current.statusMessage;
  return {
    statusMessage:
      message === null
        ? null
        : {
            icon: message.icon,
            text: message.text,
            clearAfter: message.clearAfter,
            clearsAt: message.clearsAt,
          },
    version: current.version,
  };
}
