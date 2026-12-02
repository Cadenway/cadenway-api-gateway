import type { TaskServiceClient } from '../../../../../clients/task-service.client.js';
import type { ImportRegistry } from '../../../application/ports/outbound/task-service/imports/import-registry.port.js';

/** Binds the import port to the validating task-service client. */
export function createImportRegistry(client: TaskServiceClient): ImportRegistry {
  return {
    reserveUpload: (declaration, key) => client.reserveImportUpload(declaration, key),
    createImport: (creation, key) => client.createImport(creation, key),
    listImports: (query) => client.listImports(query),
    getImport: (importId) => client.getImport(importId),
    remapColumns: (importId, columns, ifMatch) =>
      client.remapImportColumns(importId, columns, ifMatch),
    startImport: (importId, mapping, ifMatch) => client.startImport(importId, mapping, ifMatch),
    cancelImport: (importId, ifMatch) => client.cancelImport(importId, ifMatch),
    openReport: (importId, signal) => client.openImportReport(importId, signal),
  };
}
