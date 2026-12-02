import { ProblemException, type ProblemStatus } from '@cadenway/nest-common';
import { describe, expect, it, vi } from 'vitest';

import type { StorageServiceClient } from '../../../../../clients/storage-service.client.js';
import { createImportSourceTransfers } from './import-source-transfers.adapter.js';

const RESERVATION = {
  uploadId: '019a7010-4b5c-7d6e-8f7a-9b0c1d2e3f50',
  fileName: 'produit.json',
  contentType: 'application/json',
  sizeBytes: 2457600,
  expiresAt: '2026-11-08T10:15:00Z',
};

/** The adapter over a Storage client whose signing fails with the given problem. */
function refusedWith(
  status: ProblemStatus,
  code: string,
): ReturnType<typeof createImportSourceTransfers> {
  const client = {
    signImportSourceTransfer: vi.fn().mockRejectedValue(
      new ProblemException({
        status,
        code,
        details: { service: 'storage-service', maxBytes: 1 },
      }),
    ),
  } as unknown as StorageServiceClient;
  return createImportSourceTransfers(client);
}

describe('createImportSourceTransfers', () => {
  it('signs the declaration and expiry of the reservation only', async () => {
    const signImportSourceTransfer = vi.fn().mockResolvedValue({ uploadId: RESERVATION.uploadId });
    const transfers = createImportSourceTransfers({
      signImportSourceTransfer,
    } as unknown as StorageServiceClient);

    await transfers.sign({ ...RESERVATION, source: 'trello' } as typeof RESERVATION);

    expect(signImportSourceTransfer).toHaveBeenCalledExactlyOnceWith(RESERVATION.uploadId, {
      expiresAt: RESERVATION.expiresAt,
      fileName: RESERVATION.fileName,
      contentType: RESERVATION.contentType,
      sizeBytes: RESERVATION.sizeBytes,
    });
  });

  it.each([
    ['import-source.file-too-large', 'import.file-too-large'],
    ['import-source.unsupported-type', 'import.file-type-unsupported'],
    ['idempotency.key-reused', 'idempotency.key-reused'],
  ])('speaks of a Storage 422 %s as %s', async (code, publicCode) => {
    await expect(refusedWith(422, code).sign(RESERVATION)).rejects.toMatchObject({
      problem: { status: 422, code: publicCode, details: { service: 'storage-service' } },
    });
  });

  it('turns a Storage 400 about what the gateway built into 503 upstream.failed', async () => {
    await expect(refusedWith(400, 'request.invalid').sign(RESERVATION)).rejects.toMatchObject({
      problem: { status: 503, code: 'upstream.failed', details: { service: 'storage-service' } },
    });
  });

  it('passes every other problem unchanged', async () => {
    await expect(
      refusedWith(409, 'import-source.upload-expired').sign(RESERVATION),
    ).rejects.toMatchObject({ problem: { status: 409, code: 'import-source.upload-expired' } });
  });
});
