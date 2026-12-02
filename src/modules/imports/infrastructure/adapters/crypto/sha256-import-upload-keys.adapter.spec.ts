import { runWithOrganizationContext, type OrganizationContext } from '@cadenway/nest-common';
import { describe, expect, it } from 'vitest';

import {
  createSha256ImportUploadKeys,
  DERIVED_UPLOAD_KEY_PREFIX,
  UPLOAD_KEY_WINDOW_MS,
} from './sha256-import-upload-keys.adapter.js';

const CAMILLE: OrganizationContext = {
  organizationId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f',
  actor: { type: 'user', id: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30' },
  role: 'member',
  scopes: [],
};
const DECLARATION = {
  source: 'trello',
  fileName: 'produit.json',
  contentType: 'application/json',
  sizeBytes: 2457600,
};
/** The start of a ten-minute window. */
const WINDOW_START = Date.UTC(2026, 10, 8, 10, 10);

/** The key derived for a declaration at an instant, as a user in an organization. */
function keyOf(
  declaration: typeof DECLARATION,
  at: number,
  context: OrganizationContext = CAMILLE,
): string {
  return runWithOrganizationContext(context, () =>
    createSha256ImportUploadKeys(() => at).derive(declaration),
  );
}

describe('createSha256ImportUploadKeys', () => {
  it('derives one prefixed base64url SHA-256 key per declaration within a window', () => {
    const key = keyOf(DECLARATION, WINDOW_START);

    expect(key).toMatch(/^cw-gateway-upload\.v1\.[A-Za-z0-9_-]{43}$/u);
    expect(key.startsWith(DERIVED_UPLOAD_KEY_PREFIX)).toBe(true);
    expect(keyOf(DECLARATION, WINDOW_START + UPLOAD_KEY_WINDOW_MS - 1)).toBe(key);
    expect(keyOf({ ...DECLARATION, fileName: '  produit.json ' }, WINDOW_START + 1000)).toBe(key);
    expect(
      keyOf(DECLARATION, WINDOW_START, {
        ...CAMILLE,
        organizationId: CAMILLE.organizationId?.toUpperCase() ?? null,
      }),
    ).toBe(key);
  });

  it.each([
    ['a later window', DECLARATION, WINDOW_START + UPLOAD_KEY_WINDOW_MS, CAMILLE],
    ['another file name', { ...DECLARATION, fileName: 'autre.json' }, WINDOW_START, CAMILLE],
    ['another length', { ...DECLARATION, sizeBytes: 2457601 }, WINDOW_START, CAMILLE],
    [
      'another source and type',
      { ...DECLARATION, source: 'csv', contentType: 'text/csv' },
      WINDOW_START,
      CAMILLE,
    ],
    [
      'another user',
      DECLARATION,
      WINDOW_START,
      { ...CAMILLE, actor: { type: 'user', id: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b31' } },
    ],
    [
      'another organization',
      DECLARATION,
      WINDOW_START,
      { ...CAMILLE, organizationId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b40' },
    ],
  ] as const)('derives another key for %s', (_label, declaration, at, context) => {
    expect(keyOf(declaration, at, context)).not.toBe(keyOf(DECLARATION, WINDOW_START));
  });

  it('refuses to derive a key outside a verified user context', () => {
    expect(() => createSha256ImportUploadKeys().derive(DECLARATION)).toThrow(
      'An import upload key requires the verified user and organization.',
    );
  });
});
