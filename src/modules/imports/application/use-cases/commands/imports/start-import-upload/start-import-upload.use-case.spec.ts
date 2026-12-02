import { ProblemException } from '@cadenway/nest-common';
import { describe, expect, it, vi, type Mock } from 'vitest';

import type { ImportUploadKeys } from '../../../../ports/outbound/crypto/import-upload-keys/import-upload-keys.port.js';
import type { ImportRegistry } from '../../../../ports/outbound/task-service/imports/import-registry.port.js';
import { StartImportUpload } from './start-import-upload.use-case.js';

const DECLARATION = {
  source: 'csv',
  fileName: ' export.csv ',
  contentType: 'text/csv',
  sizeBytes: 120,
};
const RESERVATION = {
  uploadId: '019a7010-4b5c-7d6e-8f7a-9b0c1d2e3f50',
  fileName: 'export.csv',
  contentType: 'text/csv',
  sizeBytes: 120,
  expiresAt: '2026-11-08T10:15:00Z',
};

/** A derivation that answers one fixed key. */
function derivedKey(): { readonly keys: ImportUploadKeys; readonly derive: Mock } {
  const derive = vi.fn().mockReturnValue('cw-gateway-upload.v1.derived');
  return { keys: { derive }, derive };
}

describe('StartImportUpload', () => {
  it('reserves with the client key, then has Storage sign that reservation', async () => {
    const reserveUpload = vi.fn().mockResolvedValue(RESERVATION);
    const sign = vi.fn().mockResolvedValue({ uploadId: RESERVATION.uploadId });
    const { keys, derive } = derivedKey();
    const useCase = new StartImportUpload(
      { reserveUpload } as unknown as ImportRegistry,
      { sign },
      keys,
    );

    await expect(useCase.execute(DECLARATION, 'key')).resolves.toEqual({
      uploadId: RESERVATION.uploadId,
    });
    expect(reserveUpload).toHaveBeenCalledExactlyOnceWith(DECLARATION, 'key');
    expect(sign).toHaveBeenCalledExactlyOnceWith(RESERVATION);
    expect(derive).not.toHaveBeenCalled();
  });

  it('reserves with a derived key when the client sends none', async () => {
    const reserveUpload = vi.fn().mockResolvedValue(RESERVATION);
    const { keys, derive } = derivedKey();
    const useCase = new StartImportUpload(
      { reserveUpload } as unknown as ImportRegistry,
      { sign: vi.fn().mockResolvedValue({}) },
      keys,
    );

    await useCase.execute(DECLARATION, undefined);

    expect(derive).toHaveBeenCalledExactlyOnceWith(DECLARATION);
    expect(reserveUpload).toHaveBeenCalledExactlyOnceWith(
      DECLARATION,
      'cw-gateway-upload.v1.derived',
    );
  });

  it('never signs a refused reservation', async () => {
    const refusal = new ProblemException({ status: 403, code: 'organization.role-forbidden' });
    const sign = vi.fn();
    const useCase = new StartImportUpload(
      { reserveUpload: vi.fn().mockRejectedValue(refusal) } as unknown as ImportRegistry,
      { sign },
      derivedKey().keys,
    );

    await expect(useCase.execute(DECLARATION, undefined)).rejects.toBe(refusal);
    expect(sign).not.toHaveBeenCalled();
  });
});
