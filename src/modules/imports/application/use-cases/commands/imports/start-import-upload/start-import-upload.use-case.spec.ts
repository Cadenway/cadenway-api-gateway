import { ProblemException } from '@cadenway/nest-common';
import { describe, expect, it, vi } from 'vitest';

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

describe('StartImportUpload', () => {
  it('reserves with task-service, then has Storage sign that reservation', async () => {
    const reserveUpload = vi.fn().mockResolvedValue(RESERVATION);
    const sign = vi.fn().mockResolvedValue({ uploadId: RESERVATION.uploadId });
    const useCase = new StartImportUpload({ reserveUpload } as unknown as ImportRegistry, { sign });

    await expect(useCase.execute(DECLARATION, 'key')).resolves.toEqual({
      uploadId: RESERVATION.uploadId,
    });
    expect(reserveUpload).toHaveBeenCalledExactlyOnceWith(DECLARATION, 'key');
    expect(sign).toHaveBeenCalledExactlyOnceWith(RESERVATION);
  });

  it('never signs a refused reservation', async () => {
    const refusal = new ProblemException({ status: 403, code: 'organization.role-forbidden' });
    const sign = vi.fn();
    const useCase = new StartImportUpload(
      { reserveUpload: vi.fn().mockRejectedValue(refusal) } as unknown as ImportRegistry,
      { sign },
    );

    await expect(useCase.execute(DECLARATION, undefined)).rejects.toBe(refusal);
    expect(sign).not.toHaveBeenCalled();
  });
});
