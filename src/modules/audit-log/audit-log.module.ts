import { Module, type FactoryProvider } from '@nestjs/common';

import { ClientsModule } from '../../clients/clients.module.js';
import { OrganizationServiceClient } from '../../clients/organization-service.client.js';
import { AuthModule } from '../auth/auth.module.js';
import { RateLimitModule } from '../rate-limit/rate-limit.module.js';
import type { AuditLogRegistry } from './application/ports/outbound/organization-service/audit-log/audit-log-registry.port.js';
import { ExportAuditLog } from './application/use-cases/queries/audit-log/export-audit-log/export-audit-log.use-case.js';
import { ListAuditLog } from './application/use-cases/queries/audit-log/list-audit-log/list-audit-log.use-case.js';
import { createAuditLogRegistryAdapter } from './infrastructure/adapters/organization-service/audit-log-registry.adapter.js';
import { AuditLogController } from './presentation/http/controllers/audit-log/audit-log.controller.js';

/**
 * Constant AUDIT_LOG_REGISTRY
 *
 * @description
 * Injection token of the `AuditLogRegistry` port.
 *
 * @type {unique symbol}
 */
const AUDIT_LOG_REGISTRY: unique symbol = Symbol('AuditLogRegistry');

/**
 * Constant PROVIDERS
 *
 * @description
 * The port of the capability bound to its adapter, and the use cases bound to the port.
 *
 * @type {readonly FactoryProvider[]}
 */
const PROVIDERS: readonly FactoryProvider[] = [
  {
    provide: AUDIT_LOG_REGISTRY,
    inject: [OrganizationServiceClient],
    useFactory: createAuditLogRegistryAdapter,
  },
  {
    provide: ListAuditLog,
    inject: [AUDIT_LOG_REGISTRY],
    useFactory: (registry: AuditLogRegistry): ListAuditLog => new ListAuditLog(registry),
  },
  {
    provide: ExportAuditLog,
    inject: [AUDIT_LOG_REGISTRY],
    useFactory: (registry: AuditLogRegistry): ExportAuditLog => new ExportAuditLog(registry),
  },
];

/**
 * Class AuditLogModule
 *
 * @description
 * The audit log routes of `openapi/public/organizations.yaml` (`/v1/organization/audit-log` and
 * its CSV export). The capability owns its port to organization-service and imports the shared
 * authentication and rate-limit guards.
 */
@Module({
  imports: [AuthModule, RateLimitModule, ClientsModule],
  providers: [...PROVIDERS],
  controllers: [AuditLogController],
})
export class AuditLogModule {}
