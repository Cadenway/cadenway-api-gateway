import { requestDeadlineMiddleware } from '@cadenway/nest-common';
import {
  Module,
  RequestMethod,
  type FactoryProvider,
  type MiddlewareConsumer,
  type NestModule,
} from '@nestjs/common';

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
 * Constant AUDIT_LOG_EXPORT_BUDGET_MS
 *
 * @description
 * Request deadline of the CSV export, in milliseconds: 120 seconds, the longest body deadline of
 * the internal HTTP client.
 *
 * @type {number}
 */
const AUDIT_LOG_EXPORT_BUDGET_MS: number = 120_000;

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
export class AuditLogModule implements NestModule {
  // #region Methods
  /**
   * Method configure
   *
   * @description
   * Gives the CSV export a request deadline of 120 seconds, as the task CSV export has, so that the
   * shared 10-second budget does not cut a long download; the internal call keeps its 2-second
   * deadline for the response headers and reads the body within the time left. An incoming
   * `X-Request-Timeout-Ms` is ignored. The list keeps the shared budget.
   *
   * @param {MiddlewareConsumer} consumer - Middleware registry of NestJS.
   */
  public configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(
        requestDeadlineMiddleware({ budgetMs: AUDIT_LOG_EXPORT_BUDGET_MS, acceptIncoming: false }),
      )
      .forRoutes({ path: 'v1/organization/audit-log/export', method: RequestMethod.GET });
  }
  // #endregion
}
