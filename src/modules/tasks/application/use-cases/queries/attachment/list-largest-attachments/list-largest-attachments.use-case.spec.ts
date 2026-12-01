import { ProblemException } from '@cadenway/nest-common';
import { describe, expect, it, vi } from 'vitest';

import { AesGcmLargestAttachmentCursor } from '../../../../../infrastructure/adapters/crypto/attachment/aes-gcm-largest-attachment-cursor.adapter.js';
import { InvalidLargestAttachmentsCursor } from '../../../../models/attachment/invalid-largest-attachments-cursor.model.js';
import type { StoredAttachmentPage } from '../../../../models/attachment/stored-attachment-page.model.js';
import type { StoredAttachment } from '../../../../models/attachment/stored-attachment.model.js';
import { UnsealableLargestAttachmentsCursor } from '../../../../models/attachment/unsealable-largest-attachments-cursor.model.js';
import type { LargestAttachmentCursor } from '../../../../ports/outbound/crypto/attachment/largest-attachment-cursor.port.js';
import { ListLargestAttachments } from './list-largest-attachments.use-case.js';

const ORGANIZATION = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const OTHER_ORGANIZATION = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30';

const VIDEO: StoredAttachment = {
  id: '019a7004-3b2c-7d4e-8f5a-6b7c8d9e0f21',
  taskKey: 'CAD-482',
  fileName: 'Visite-chantier-Roubaix.mp4',
  contentType: 'video/mp4',
  sizeBytes: 25165824,
  authorUserId: '019a5f3c-9e1f-7b2a-8c3d-4e5f6a7b8c31',
  uploadedAt: '2026-10-21T14:12:00Z',
  version: 1,
};
const PRIVATE: StoredAttachment = {
  id: '019a7004-3b2c-7d4e-8f5a-6b7c8d9e0f99',
  taskKey: 'RH-12',
  fileName: 'Contrat-confidentiel.pdf',
  contentType: 'application/pdf',
  sizeBytes: 23068672,
  authorUserId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30',
  uploadedAt: '2026-09-03T16:20:00Z',
  version: 2,
};
const ARCHIVE: StoredAttachment = {
  id: '019a7004-3b2c-7d4e-8f5a-6b7c8d9e0f22',
  taskKey: 'CAD-482',
  fileName: 'Photos-HD.zip',
  contentType: 'application/zip',
  sizeBytes: 19922944,
  authorUserId: null,
  uploadedAt: '2026-09-12T09:40:00Z',
  version: 1,
};

function setUp(page: StoredAttachmentPage, visible: readonly string[] = []) {
  const registry = {
    authorize: vi.fn(() => Promise.resolve()),
    list: vi.fn(() => Promise.resolve(page)),
    visibleTaskKeys: vi.fn(() => Promise.resolve(new Set(visible) as ReadonlySet<string>)),
  };
  const cursors = new AesGcmLargestAttachmentCursor(Buffer.alloc(32, 7));
  return { registry, cursors, listing: new ListLargestAttachments(registry, cursors) };
}

describe('ListLargestAttachments', () => {
  it('keeps every record in storage order and redacts those of unreadable tasks to size and date', async () => {
    const { registry, listing } = setUp({ items: [VIDEO, PRIVATE, ARCHIVE], nextCursor: null }, [
      'CAD-482',
    ]);

    const page = await listing.execute({ limit: 3 }, ORGANIZATION);

    expect(page).toEqual({
      items: [
        { redacted: false, ...VIDEO },
        { redacted: true, sizeBytes: PRIVATE.sizeBytes, uploadedAt: PRIVATE.uploadedAt },
        { redacted: false, ...ARCHIVE },
      ],
      nextCursor: null,
    });
    expect(Object.keys(page.items[1] ?? {}).sort()).toEqual([
      'redacted',
      'sizeBytes',
      'uploadedAt',
    ]);
    const serialized = JSON.stringify(page);
    for (const secret of [
      PRIVATE.id,
      PRIVATE.taskKey,
      PRIVATE.fileName,
      PRIVATE.contentType,
      PRIVATE.authorUserId,
    ]) {
      expect(serialized).not.toContain(secret);
    }
    expect(registry.visibleTaskKeys).toHaveBeenCalledTimes(1);
    expect(registry.visibleTaskKeys).toHaveBeenCalledWith(['CAD-482', 'RH-12']);
    expect(registry.list).toHaveBeenCalledWith(undefined, 3);
  });

  it('redacts every record when the caller reads none of the tasks', async () => {
    const { listing } = setUp({ items: [VIDEO, ARCHIVE], nextCursor: null });

    const page = await listing.execute({ limit: 50 }, ORGANIZATION);

    expect(page.items).toEqual([
      { redacted: true, sizeBytes: VIDEO.sizeBytes, uploadedAt: VIDEO.uploadedAt },
      { redacted: true, sizeBytes: ARCHIVE.sizeBytes, uploadedAt: ARCHIVE.uploadedAt },
    ]);
  });

  it('answers an empty storage page as it is, with a sealed cursor and no visibility call', async () => {
    const { registry, cursors, listing } = setUp({ items: [], nextCursor: 'storage-cursor-1' });

    const page = await listing.execute({ limit: 10 }, ORGANIZATION);

    expect(page.items).toEqual([]);
    expect(page.nextCursor).not.toBeNull();
    expect(page.nextCursor).not.toContain('storage-cursor-1');
    expect(cursors.open(page.nextCursor ?? '', ORGANIZATION)).toBe('storage-cursor-1');
    expect(registry.visibleTaskKeys).not.toHaveBeenCalled();
  });

  it('opens a cursor it sealed and relays the storage cursor', async () => {
    const { registry, cursors, listing } = setUp({ items: [], nextCursor: null });
    const sealed = cursors.seal('storage-cursor-2', ORGANIZATION) ?? '';

    await listing.execute({ cursor: sealed, limit: 10 }, ORGANIZATION);

    expect(registry.list).toHaveBeenCalledWith('storage-cursor-2', 10);
  });

  it('refuses a cursor sealed for another organization before any call', async () => {
    const { registry, cursors, listing } = setUp({ items: [], nextCursor: null });
    const foreign = cursors.seal('storage-cursor-3', OTHER_ORGANIZATION) ?? '';

    await expect(listing.execute({ cursor: foreign, limit: 10 }, ORGANIZATION)).rejects.toThrow(
      InvalidLargestAttachmentsCursor,
    );
    await expect(
      listing.execute({ cursor: 'storage-cursor-3', limit: 10 }, ORGANIZATION),
    ).rejects.toThrow(InvalidLargestAttachmentsCursor);
    expect(registry.authorize).not.toHaveBeenCalled();
    expect(registry.list).not.toHaveBeenCalled();
  });

  it('reads no storage page when the role check fails', async () => {
    const { registry, listing } = setUp({ items: [VIDEO], nextCursor: null });
    registry.authorize.mockRejectedValueOnce(
      new ProblemException({ status: 403, code: 'organization.role-forbidden' }),
    );

    await expect(listing.execute({ limit: 10 }, ORGANIZATION)).rejects.toMatchObject({
      problem: { status: 403, code: 'organization.role-forbidden' },
    });
    expect(registry.list).not.toHaveBeenCalled();
  });

  it('answers no item when task-service cannot decide', async () => {
    const { registry, listing } = setUp({ items: [VIDEO, PRIVATE], nextCursor: 'next' });
    registry.visibleTaskKeys.mockRejectedValueOnce(
      new ProblemException({ status: 503, code: 'task.visibility-unavailable' }),
    );

    await expect(listing.execute({ limit: 10 }, ORGANIZATION)).rejects.toMatchObject({
      problem: { status: 503, code: 'task.visibility-unavailable' },
    });
  });

  it('fails a storage cursor it cannot seal', async () => {
    const cursors: LargestAttachmentCursor = { seal: () => null, open: () => null };
    const registry = {
      authorize: vi.fn(() => Promise.resolve()),
      list: vi.fn(() => Promise.resolve({ items: [], nextCursor: 'x'.repeat(2000) })),
      visibleTaskKeys: vi.fn(() => Promise.resolve(new Set<string>())),
    };

    await expect(
      new ListLargestAttachments(registry, cursors).execute({ limit: 10 }, ORGANIZATION),
    ).rejects.toThrow(UnsealableLargestAttachmentsCursor);
  });
});
