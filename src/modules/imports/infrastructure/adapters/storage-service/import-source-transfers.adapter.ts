import { ProblemException } from '@cadenway/nest-common';

import type { StorageServiceClient } from '../../../../../clients/storage-service.client.js';
import type { ImportSourceTransfers } from '../../../application/ports/outbound/storage-service/import-sources/import-source-transfers.port.js';

/** `details.service` of the problems of the signing. */
const STORAGE_SERVICE = 'storage-service';

/** Storage refusals of a declaration, by the code the public import routes give the same refusal. */
const IMPORT_CODES: Readonly<Record<string, string>> = {
  'import-source.file-too-large': 'import.file-too-large',
  'import-source.unsupported-type': 'import.file-type-unsupported',
};

/**
 * Speaks the vocabulary of the import routes for a Storage refusal. The declaration was already
 * accepted by task-service, so Storage refuses it again only after a change of limits between the
 * two calls: its codes become those of the public routes. A `400` of Storage is about what the
 * gateway built, never the caller's request: it is a `503 upstream.failed`. Every other problem
 * passes unchanged, for the route to relay or turn into `503 upstream.failed`.
 */
function inImportTerms(error: unknown): unknown {
  if (!(error instanceof ProblemException)) return error;
  const { status, code, details } = error.problem;
  if (status === 400) {
    return new ProblemException({
      status: 503,
      code: 'upstream.failed',
      detail: 'A service this request depends on is not available.',
      details: { service: STORAGE_SERVICE },
      cause: new Error(`${STORAGE_SERVICE} refused the signing built by the gateway: ${code}.`),
    });
  }
  const renamed = IMPORT_CODES[code];
  if (status !== 422 || renamed === undefined) return error;
  return new ProblemException({
    status,
    code: renamed,
    ...(details === undefined ? {} : { details }),
    cause: error,
  });
}

/** Binds the transfer port to the validating storage-service client. */
export function createImportSourceTransfers(client: StorageServiceClient): ImportSourceTransfers {
  return {
    sign: async ({ uploadId, expiresAt, fileName, contentType, sizeBytes }) => {
      try {
        return await client.signImportSourceTransfer(uploadId, {
          expiresAt,
          fileName,
          contentType,
          sizeBytes,
        });
      } catch (error: unknown) {
        throw inImportTerms(error);
      }
    },
  };
}
