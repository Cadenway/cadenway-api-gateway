import {
  createCipheriv,
  createDecipheriv,
  createSecretKey,
  hkdfSync,
  randomBytes,
  type KeyObject,
} from 'node:crypto';

import type { LargestAttachmentCursor } from '../../../../application/ports/outbound/crypto/attachment/largest-attachment-cursor.port.js';

const VERSION = 1;
const OPERATION = 'listLargestAttachments';
const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const OVERHEAD_BYTES = 1 + NONCE_BYTES + TAG_BYTES;
/**
 * Largest storage cursor the gateway seals, in UTF-8 bytes. The internal contract sets no bound;
 * a longer cursor is refused by `seal` and the route answers `503 upstream.failed`.
 */
const MAX_CURSOR_BYTES = 1024;
const MAX_ENVELOPE_LENGTH = Math.ceil(((OVERHEAD_BYTES + MAX_CURSOR_BYTES) * 4) / 3);

/** Binds the envelope version, the operation and the verified organization without exposing them. */
function associatedData(organizationId: string): Buffer {
  return Buffer.from(JSON.stringify([VERSION, OPERATION, organizationId.toLowerCase()]));
}

/**
 * Keeps the storage-service cursor of `GET /v1/attachments/largest` confidential: it may carry the
 * id of the last record of a page, a redacted one included. AES-256-GCM with a random nonce, the
 * key derived once by HKDF from the replica-shared signer secret with its own label, so that no
 * other cursor of the gateway opens here.
 */
export class AesGcmLargestAttachmentCursor implements LargestAttachmentCursor {
  // #region Properties
  /** Separate symmetric key derived once for this operation. */
  private readonly key: KeyObject;
  // #endregion

  // #region Constructor
  /** Derives the cursor key from the validated replica-shared signer secret. */
  public constructor(secret: Uint8Array) {
    this.key = createSecretKey(
      Buffer.from(
        hkdfSync(
          'sha256',
          secret,
          'cadenway-api-gateway/attachments',
          'largest-attachments-cursor/aes-256-gcm/v1',
          KEY_BYTES,
        ),
      ),
    );
  }
  // #endregion

  // #region Methods
  /** Emits canonical base64url of version, random nonce, authentication tag and ciphertext. */
  public seal(cursor: string, organizationId: string): string | null {
    const length = Buffer.byteLength(cursor);
    if (length === 0 || length > MAX_CURSOR_BYTES) return null;

    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.key, nonce, { authTagLength: TAG_BYTES });
    cipher.setAAD(associatedData(organizationId));
    const ciphertext = Buffer.concat([cipher.update(cursor, 'utf8'), cipher.final()]);
    return Buffer.concat([Buffer.from([VERSION]), nonce, cipher.getAuthTag(), ciphertext]).toString(
      'base64url',
    );
  }

  /** Refuses noncanonical, oversized, unauthenticated and other-organization envelopes alike. */
  public open(cursor: string, organizationId: string): string | null {
    if (cursor.length > MAX_ENVELOPE_LENGTH) return null;
    const envelope = Buffer.from(cursor, 'base64url');
    if (
      envelope.length <= OVERHEAD_BYTES ||
      envelope.length > OVERHEAD_BYTES + MAX_CURSOR_BYTES ||
      envelope[0] !== VERSION ||
      envelope.toString('base64url') !== cursor
    ) {
      return null;
    }

    const nonceEnd = 1 + NONCE_BYTES;
    const decipher = createDecipheriv(ALGORITHM, this.key, envelope.subarray(1, nonceEnd), {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(associatedData(organizationId));
    decipher.setAuthTag(envelope.subarray(nonceEnd, OVERHEAD_BYTES));
    try {
      return Buffer.concat([
        decipher.update(envelope.subarray(OVERHEAD_BYTES)),
        decipher.final(),
      ]).toString('utf8');
    } catch {
      return null;
    }
  }
  // #endregion
}
