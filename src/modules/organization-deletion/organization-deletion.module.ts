import { Module, type FactoryProvider } from '@nestjs/common';

import { BillingServiceClient } from '../../clients/billing-service.client.js';
import { ClientsModule } from '../../clients/clients.module.js';
import { IdentityServiceClient } from '../../clients/identity-service.client.js';
import { OrganizationServiceClient } from '../../clients/organization-service.client.js';
import { TaskServiceClient } from '../../clients/task-service.client.js';
import { AuthModule } from '../auth/auth.module.js';
import { RateLimitModule } from '../rate-limit/rate-limit.module.js';
import type { OrganizationStorage } from './application/ports/outbound/billing/organization-storage/organization-storage.port.js';
import type { RecentAuthentications } from './application/ports/outbound/identity/recent-authentications/recent-authentications.port.js';
import type { OrganizationDeletionRegistry } from './application/ports/outbound/organization-service/organization-deletions/organization-deletion-registry.port.js';
import type { OrganizationContent } from './application/ports/outbound/task-service/organization-content/organization-content.port.js';
import { AuthorizeOrganizationDeletion } from './application/use-cases/commands/deletion/authorize-organization-deletion/authorize-organization-deletion.use-case.js';
import { ScheduleOrganizationDeletion } from './application/use-cases/commands/deletion/schedule-organization-deletion/schedule-organization-deletion.use-case.js';
import { CancelOrganizationDeletion } from './application/use-cases/commands/owned/cancel-organization-deletion/cancel-organization-deletion.use-case.js';
import { GetOrganizationDeletionImpact } from './application/use-cases/queries/deletion/get-organization-deletion-impact/get-organization-deletion-impact.use-case.js';
import { ListOwnedOrganizationDeletions } from './application/use-cases/queries/owned/list-owned-organization-deletions/list-owned-organization-deletions.use-case.js';
import { createOrganizationStorageAdapter } from './infrastructure/adapters/billing/organization-storage.adapter.js';
import { createRecentAuthenticationsAdapter } from './infrastructure/adapters/identity/recent-authentications.adapter.js';
import { createOrganizationDeletionRegistryAdapter } from './infrastructure/adapters/organization-service/organization-deletion-registry.adapter.js';
import { createOrganizationContentAdapter } from './infrastructure/adapters/task-service/organization-content.adapter.js';
import { OrganizationDeletionController } from './presentation/http/controllers/organization-deletion/organization-deletion.controller.js';
import { OwnedOrganizationDeletionsController } from './presentation/http/controllers/owned-organization-deletions/owned-organization-deletions.controller.js';

/** Injection token of the `OrganizationDeletionRegistry` port. */
const ORGANIZATION_DELETION_REGISTRY: unique symbol = Symbol('OrganizationDeletionRegistry');

/** Injection token of the `RecentAuthentications` port. */
const RECENT_AUTHENTICATIONS: unique symbol = Symbol('RecentAuthentications');

/** Injection token of the `OrganizationContent` port. */
const ORGANIZATION_CONTENT: unique symbol = Symbol('OrganizationContent');

/** Injection token of the `OrganizationStorage` port. */
const ORGANIZATION_STORAGE: unique symbol = Symbol('OrganizationStorage');

/**
 * Constant PROVIDERS
 *
 * @description
 * The ports of the capability bound to their adapters, and the use cases bound to the ports.
 *
 * @type {readonly FactoryProvider[]}
 */
const PROVIDERS: readonly FactoryProvider[] = [
  {
    provide: ORGANIZATION_DELETION_REGISTRY,
    inject: [OrganizationServiceClient],
    useFactory: createOrganizationDeletionRegistryAdapter,
  },
  {
    provide: RECENT_AUTHENTICATIONS,
    inject: [IdentityServiceClient],
    useFactory: createRecentAuthenticationsAdapter,
  },
  {
    provide: ORGANIZATION_CONTENT,
    inject: [TaskServiceClient],
    useFactory: createOrganizationContentAdapter,
  },
  {
    provide: ORGANIZATION_STORAGE,
    inject: [BillingServiceClient],
    useFactory: createOrganizationStorageAdapter,
  },
  {
    provide: GetOrganizationDeletionImpact,
    inject: [ORGANIZATION_DELETION_REGISTRY, ORGANIZATION_CONTENT, ORGANIZATION_STORAGE],
    useFactory: (
      registry: OrganizationDeletionRegistry,
      content: OrganizationContent,
      storage: OrganizationStorage,
    ): GetOrganizationDeletionImpact =>
      new GetOrganizationDeletionImpact(registry, content, storage),
  },
  {
    provide: AuthorizeOrganizationDeletion,
    inject: [RECENT_AUTHENTICATIONS],
    useFactory: (authentications: RecentAuthentications): AuthorizeOrganizationDeletion =>
      new AuthorizeOrganizationDeletion(authentications),
  },
  {
    provide: ScheduleOrganizationDeletion,
    inject: [ORGANIZATION_DELETION_REGISTRY],
    useFactory: (registry: OrganizationDeletionRegistry): ScheduleOrganizationDeletion =>
      new ScheduleOrganizationDeletion(registry),
  },
  {
    provide: ListOwnedOrganizationDeletions,
    inject: [ORGANIZATION_DELETION_REGISTRY],
    useFactory: (registry: OrganizationDeletionRegistry): ListOwnedOrganizationDeletions =>
      new ListOwnedOrganizationDeletions(registry),
  },
  {
    provide: CancelOrganizationDeletion,
    inject: [ORGANIZATION_DELETION_REGISTRY],
    useFactory: (registry: OrganizationDeletionRegistry): CancelOrganizationDeletion =>
      new CancelOrganizationDeletion(registry),
  },
];

/**
 * Class OrganizationDeletionModule
 *
 * @description
 * The deletion routes of `openapi/public/organizations.yaml`: the owner's side on
 * `/v1/organization/deletion-impact` and `/v1/organization/deletion`, and the owner's pending
 * deletions on `/v1/me/organization-deletions`. The capability owns its ports to
 * organization-service, identity-service (the recent authentication of the session), task-service
 * and billing-service (the content and storage of the impact) and imports the shared
 * authentication and rate-limit guards.
 */
@Module({
  imports: [AuthModule, RateLimitModule, ClientsModule],
  providers: [...PROVIDERS],
  controllers: [OrganizationDeletionController, OwnedOrganizationDeletionsController],
})
export class OrganizationDeletionModule {}
