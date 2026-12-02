import { createHash } from 'node:crypto';

import { getOrganizationContext } from '@cadenway/nest-common';

import type { ImportUploadKeys } from '../../../application/ports/outbound/crypto/import-upload-keys/import-upload-keys.port.js';

/**
 * Prefix of every derived key: it names the gateway and the derivation version, so a key a
 * client sends is never mistaken for one, and a later derivation never replays an earlier one.
 */
export const DERIVED_UPLOAD_KEY_PREFIX = 'cw-gateway-upload.v1.';

/** Width of the time window in which retries of one declaration share a key: ten minutes. */
export const UPLOAD_KEY_WINDOW_MS = 10 * 60 * 1000;

/**
 * Derives the reservation key from SHA-256 over the verified user and organization (lowercase),
 * the declaration (source, trimmed file name, media type, length) and the index of the ten-minute
 * UTC window, encoded in base64url after the prefix: 64 characters, within the 255 the internal
 * contract allows. The inputs are serialized as a JSON array, so no two declarations share one
 * input. Nothing here is logged.
 *
 * @param {() => number} now - Current time in milliseconds since the epoch; `Date.now` in service.
 * @returns {ImportUploadKeys} The key derivation.
 */
export function createSha256ImportUploadKeys(
  now: () => number = () => Date.now(),
): ImportUploadKeys {
  return {
    derive: ({ source, fileName, contentType, sizeBytes }) => {
      const context = getOrganizationContext();
      if (
        context?.actor.type !== 'user' ||
        context.actor.id === null ||
        context.organizationId === null
      ) {
        throw new Error('An import upload key requires the verified user and organization.');
      }
      const input = JSON.stringify([
        context.actor.id.toLowerCase(),
        context.organizationId.toLowerCase(),
        source,
        fileName.trim(),
        contentType,
        sizeBytes,
        Math.floor(now() / UPLOAD_KEY_WINDOW_MS),
      ]);
      return `${DERIVED_UPLOAD_KEY_PREFIX}${createHash('sha256').update(input, 'utf8').digest('base64url')}`;
    },
  };
}
