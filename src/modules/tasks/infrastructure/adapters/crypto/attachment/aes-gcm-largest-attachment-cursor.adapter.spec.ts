import { describe, expect, it } from 'vitest';

import { AesGcmInboxPageCursor } from '../../../../../inbox/infrastructure/adapters/crypto/inbox/aes-gcm-inbox-page-cursor.adapter.js';
import { AesGcmLargestAttachmentCursor } from './aes-gcm-largest-attachment-cursor.adapter.js';

const SECRET = Buffer.alloc(32, 1);
const ORGANIZATION = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const STORAGE_CURSOR = 'eyJzaXplIjoyMzA2ODY3MiwiaWQiOiIwMTlhNzAwNC0zYjJjIn0';
/** Envelope offsets of the version, nonce, tag and ciphertext boundaries, plus one deep ciphertext byte. */
const TAMPERED_OFFSETS = [0, 1, 12, 13, 28, 29, 75];

/**
 * Flips the low bit of one decoded envelope byte and re-encodes it canonically, so the result always
 * differs from the sealed cursor whatever its random nonce and ciphertext are.
 */
function flipEnvelopeByte(sealed: string, offset: number): string {
  const envelope = Buffer.from(sealed, 'base64url');
  envelope.writeUInt8(envelope.readUInt8(offset) ^ 1, offset);
  return envelope.toString('base64url');
}

describe('AesGcmLargestAttachmentCursor', () => {
  const cursors = new AesGcmLargestAttachmentCursor(SECRET);

  it('seals a storage cursor that only opens for the same organization', () => {
    const sealed = cursors.seal(STORAGE_CURSOR, ORGANIZATION);

    expect(sealed).not.toContain(STORAGE_CURSOR);
    expect(cursors.open(sealed, ORGANIZATION)).toBe(STORAGE_CURSOR);
    expect(cursors.open(sealed, ORGANIZATION.toUpperCase())).toBe(STORAGE_CURSOR);
    expect(cursors.open(sealed, '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30')).toBeNull();
  });

  it('seals any storage cursor the internal contract permits, long or empty, and opens it again', () => {
    const long = `${'0123456789abcdef'.repeat(256)}é`;
    const sealed = cursors.seal(long, ORGANIZATION);

    expect(Buffer.byteLength(long)).toBeGreaterThan(4096);
    expect(sealed).toMatch(/^[A-Za-z0-9_-]+$/u);
    expect(sealed).toHaveLength(Math.ceil(((29 + Buffer.byteLength(long)) * 4) / 3));
    expect(cursors.open(sealed, ORGANIZATION)).toBe(long);
    expect(cursors.open(cursors.seal('', ORGANIZATION), ORGANIZATION)).toBe('');
  });

  it('draws a fresh nonce for every seal', () => {
    expect(cursors.seal(STORAGE_CURSOR, ORGANIZATION)).not.toBe(
      cursors.seal(STORAGE_CURSOR, ORGANIZATION),
    );
  });

  it('refuses a cursor of another operation sealed with the same secret', () => {
    const inbox = new AesGcmInboxPageCursor(SECRET).seal(STORAGE_CURSOR, {
      userId: '019a5f3c-9e1f-7b2a-8c3d-4e5f6a7b8c31',
      organizationId: ORGANIZATION,
      state: 'active',
    });

    expect(inbox).not.toBeNull();
    expect(cursors.open(inbox ?? '', ORGANIZATION)).toBeNull();
  });

  it('refuses a cursor sealed with another secret, tampered, truncated or noncanonical', () => {
    const sealed = cursors.seal(STORAGE_CURSOR, ORGANIZATION);
    const long = cursors.seal('x'.repeat(4096), ORGANIZATION);
    const other = new AesGcmLargestAttachmentCursor(Buffer.alloc(32, 2));
    const last = sealed.at(-1) === 'A' ? 'B' : 'A';

    expect(other.open(sealed, ORGANIZATION)).toBeNull();
    expect(cursors.open(`${sealed.slice(0, -1)}${last}`, ORGANIZATION)).toBeNull();
    for (const offset of TAMPERED_OFFSETS) {
      expect(cursors.open(flipEnvelopeByte(long, offset), ORGANIZATION)).toBeNull();
    }
    expect(cursors.open(sealed.slice(0, 20), ORGANIZATION)).toBeNull();
    expect(cursors.open(`${sealed}=`, ORGANIZATION)).toBeNull();
    expect(cursors.open(STORAGE_CURSOR, ORGANIZATION)).toBeNull();
    expect(cursors.open('', ORGANIZATION)).toBeNull();
    expect(cursors.open('A'.repeat(5000), ORGANIZATION)).toBeNull();
  });
});
