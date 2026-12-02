import { Module, type FactoryProvider } from '@nestjs/common';

import { ClientsModule } from '../../clients/clients.module.js';
import { StorageServiceClient } from '../../clients/storage-service.client.js';
import { TaskServiceClient } from '../../clients/task-service.client.js';
import { AuthModule } from '../auth/auth.module.js';
import { RateLimitModule } from '../rate-limit/rate-limit.module.js';
import type { ImportUploadKeys } from './application/ports/outbound/crypto/import-upload-keys/import-upload-keys.port.js';
import type { ImportSourceTransfers } from './application/ports/outbound/storage-service/import-sources/import-source-transfers.port.js';
import type { ImportRegistry } from './application/ports/outbound/task-service/imports/import-registry.port.js';
import { CancelImport } from './application/use-cases/commands/imports/cancel-import/cancel-import.use-case.js';
import { CreateImport } from './application/use-cases/commands/imports/create-import/create-import.use-case.js';
import { RemapImportColumns } from './application/use-cases/commands/imports/remap-import-columns/remap-import-columns.use-case.js';
import { StartImportUpload } from './application/use-cases/commands/imports/start-import-upload/start-import-upload.use-case.js';
import { StartImport } from './application/use-cases/commands/imports/start-import/start-import.use-case.js';
import { GetImportReport } from './application/use-cases/queries/imports/get-import-report/get-import-report.use-case.js';
import { GetImport } from './application/use-cases/queries/imports/get-import/get-import.use-case.js';
import { ListImports } from './application/use-cases/queries/imports/list-imports/list-imports.use-case.js';
import { createSha256ImportUploadKeys } from './infrastructure/adapters/crypto/sha256-import-upload-keys.adapter.js';
import { createImportSourceTransfers } from './infrastructure/adapters/storage-service/import-source-transfers.adapter.js';
import { createImportRegistry } from './infrastructure/adapters/task-service/import-registry.adapter.js';
import { ImportsController } from './presentation/http/controllers/imports/imports.controller.js';

/** Injection token of the task-service import port. */
const REGISTRY = Symbol('ImportRegistry');

/** Injection token of the storage-service transfer port. */
const TRANSFERS = Symbol('ImportSourceTransfers');

/** Injection token of the derivation of reservation keys. */
const KEYS = Symbol('ImportUploadKeys');

/** Builds the provider of a use case that only needs the task-service port. */
function relayed<TUseCase>(
  useCase: new (registry: ImportRegistry) => TUseCase,
): FactoryProvider<TUseCase> {
  return {
    provide: useCase,
    inject: [REGISTRY],
    useFactory: (registry: ImportRegistry): TUseCase => new useCase(registry),
  };
}

/** The import routes of `openapi/public/imports.yaml`, served by task-service and Storage. */
@Module({
  imports: [ClientsModule, AuthModule, RateLimitModule],
  controllers: [ImportsController],
  providers: [
    { provide: REGISTRY, inject: [TaskServiceClient], useFactory: createImportRegistry },
    { provide: TRANSFERS, inject: [StorageServiceClient], useFactory: createImportSourceTransfers },
    { provide: KEYS, useFactory: (): ImportUploadKeys => createSha256ImportUploadKeys() },
    {
      provide: StartImportUpload,
      inject: [REGISTRY, TRANSFERS, KEYS],
      useFactory: (
        registry: ImportRegistry,
        transfers: ImportSourceTransfers,
        keys: ImportUploadKeys,
      ): StartImportUpload => new StartImportUpload(registry, transfers, keys),
    },
    relayed(CreateImport),
    relayed(ListImports),
    relayed(GetImport),
    relayed(RemapImportColumns),
    relayed(StartImport),
    relayed(CancelImport),
    relayed(GetImportReport),
  ],
})
export class ImportsModule {}
