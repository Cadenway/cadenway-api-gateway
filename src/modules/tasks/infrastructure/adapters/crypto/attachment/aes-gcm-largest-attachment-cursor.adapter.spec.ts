import { describe, expect, it } from 'vitest';

import { AesGcmLargestAttachmentCursor } from './aes-gcm-largest-attachment-cursor.adapter.js';

const ORGANIZATION = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const STORAGE_CURSOR = 'eyJzaXplIjoyMzA2ODY3MiwiaWQiOiIwMTlhNzAwNC0zYjJjIn0';

describe('AesGcmLargestAttachmentCursor', () => {
  const cursors = new AesGcmLargestAttachmentCursor(Buffer.alloc(32, 1));

  it('seals a storage cursor that only opens for the same organization', () => {
    const sealed = cursors.seal(STORAGE_CURSOR, ORGANIZATION) ?? '';

    expect(sealed).not.toContain(STORAGE_CURSOR);
    expect(cursors.open(sealed, ORGANIZATION)).toBe(STORAGE_CURSOR);
    expect(cursors.open(sealed, ORGANIZATION.toUpperCase())).toBe(STORAGE_CURSOR);
    expect(cursors.open(sealed, '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30')).toBeNull();
  });

  it('draws a fresh nonce for every seal', () => {
    expect(cursors.seal(STORAGE_CURSOR, ORGANIZATION)).not.toBe(
      cursors.seal(STORAGE_CURSOR, ORGANIZATION),
    );
  });

  it('refuses a cursor sealed with another secret, tampered, noncanonical or oversized', () => {
    const sealed = cursors.seal(STORAGE_CURSOR, ORGANIZATION) ?? '';
    const other = new AesGcmLargestAttachmentCursor(Buffer.alloc(32, 2));
    const last = sealed.at(-1) === 'A' ? 'B' : 'A';

    expect(other.open(sealed, ORGANIZATION)).toBeNull();
    expect(cursors.open(`${sealed.slice(0, -1)}${last}`, ORGANIZATION)).toBeNull();
    expect(cursors.open(`${sealed}=`, ORGANIZATION)).toBeNull();
    expect(cursors.open(STORAGE_CURSOR, ORGANIZATION)).toBeNull();
    expect(cursors.open('', ORGANIZATION)).toBeNull();
    expect(cursors.open('A'.repeat(5000), ORGANIZATION)).toBeNull();
  });

  it('does not seal an empty or oversized storage cursor', () => {
    expect(cursors.seal('', ORGANIZATION)).toBeNull();
    expect(cursors.seal('x'.repeat(1025), ORGANIZATION)).toBeNull();
    expect(cursors.seal('x'.repeat(1024), ORGANIZATION)).not.toBeNull();
  });
});
