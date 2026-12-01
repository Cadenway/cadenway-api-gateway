import { Module, type FactoryProvider } from '@nestjs/common';

import { ClientsModule } from '../../clients/clients.module.js';
import { IdentityServiceClient } from '../../clients/identity-service.client.js';
import { OrganizationServiceClient } from '../../clients/organization-service.client.js';
import { AuthModule } from '../auth/auth.module.js';
import { RateLimitModule } from '../rate-limit/rate-limit.module.js';
import type { RecentAuthentications } from './application/ports/outbound/identity/recent-authentications/recent-authentications.port.js';
import type { OwnershipTransferRegistry } from './application/ports/outbound/organization-service/ownership-transfers/ownership-transfer-registry.port.js';
import { AuthorizeOwnershipTransfer } from './application/use-cases/commands/ownership-transfers/authorize-ownership-transfer/authorize-ownership-transfer.use-case.js';
import { CancelOwnershipTransfer } from './application/use-cases/commands/ownership-transfers/cancel-ownership-transfer/cancel-ownership-transfer.use-case.js';
import { RequestOwnershipTransfer } from './application/use-cases/commands/ownership-transfers/request-ownership-transfer/request-ownership-transfer.use-case.js';
import { AcceptOwnershipTransfer } from './application/use-cases/commands/received/accept-ownership-transfer/accept-ownership-transfer.use-case.js';
import { DeclineOwnershipTransfer } from './application/use-cases/commands/received/decline-ownership-transfer/decline-ownership-transfer.use-case.js';
import { GetOwnershipTransfer } from './application/use-cases/queries/ownership-transfers/get-ownership-transfer/get-ownership-transfer.use-case.js';
import { ListReceivedOwnershipTransfers } from './application/use-cases/queries/received/list-received-ownership-transfers/list-received-ownership-transfers.use-case.js';
import { createRecentAuthenticationsAdapter } from './infrastructure/adapters/identity/recent-authentications.adapter.js';
import { createOwnershipTransferRegistryAdapter } from './infrastructure/adapters/organization-service/ownership-transfer-registry.adapter.js';
import { OwnershipTransferController } from './presentation/http/controllers/ownership-transfer/ownership-transfer.controller.js';
import { ReceivedOwnershipTransfersController } from './presentation/http/controllers/received-ownership-transfers/received-ownership-transfers.controller.js';

/**
 * Constant OWNERSHIP_TRANSFER_REGISTRY
 *
 * @description
 * Injection token of the `OwnershipTransferRegistry` port.
 *
 * @type {unique symbol}
 */
const OWNERSHIP_TRANSFER_REGISTRY: unique symbol = Symbol('OwnershipTransferRegistry');

/**
 * Constant RECENT_AUTHENTICATIONS
 *
 * @description
 * Injection token of the `RecentAuthentications` port.
 *
 * @type {unique symbol}
 */
const RECENT_AUTHENTICATIONS: unique symbol = Symbol('RecentAuthentications');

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
    provide: OWNERSHIP_TRANSFER_REGISTRY,
    inject: [OrganizationServiceClient],
    useFactory: createOwnershipTransferRegistryAdapter,
  },
  {
    provide: RECENT_AUTHENTICATIONS,
    inject: [IdentityServiceClient],
    useFactory: createRecentAuthenticationsAdapter,
  },
  {
    provide: GetOwnershipTransfer,
    inject: [OWNERSHIP_TRANSFER_REGISTRY],
    useFactory: (registry: OwnershipTransferRegistry): GetOwnershipTransfer =>
      new GetOwnershipTransfer(registry),
  },
  {
    provide: AuthorizeOwnershipTransfer,
    inject: [RECENT_AUTHENTICATIONS],
    useFactory: (authentications: RecentAuthentications): AuthorizeOwnershipTransfer =>
      new AuthorizeOwnershipTransfer(authentications),
  },
  {
    provide: RequestOwnershipTransfer,
    inject: [OWNERSHIP_TRANSFER_REGISTRY],
    useFactory: (registry: OwnershipTransferRegistry): RequestOwnershipTransfer =>
      new RequestOwnershipTransfer(registry),
  },
  {
    provide: CancelOwnershipTransfer,
    inject: [OWNERSHIP_TRANSFER_REGISTRY],
    useFactory: (registry: OwnershipTransferRegistry): CancelOwnershipTransfer =>
      new CancelOwnershipTransfer(registry),
  },
  {
    provide: ListReceivedOwnershipTransfers,
    inject: [OWNERSHIP_TRANSFER_REGISTRY],
    useFactory: (registry: OwnershipTransferRegistry): ListReceivedOwnershipTransfers =>
      new ListReceivedOwnershipTransfers(registry),
  },
  {
    provide: AcceptOwnershipTransfer,
    inject: [OWNERSHIP_TRANSFER_REGISTRY],
    useFactory: (registry: OwnershipTransferRegistry): AcceptOwnershipTransfer =>
      new AcceptOwnershipTransfer(registry),
  },
  {
    provide: DeclineOwnershipTransfer,
    inject: [OWNERSHIP_TRANSFER_REGISTRY],
    useFactory: (registry: OwnershipTransferRegistry): DeclineOwnershipTransfer =>
      new DeclineOwnershipTransfer(registry),
  },
];

/**
 * Class OwnershipTransfersModule
 *
 * @description
 * The transfer of ownership routes of `openapi/public/organizations.yaml`: the owner's side on
 * `/v1/organization/ownership-transfer` and the proposed owner's on `/v1/me/ownership-transfers`.
 * The capability owns its ports to organization-service and to identity-service (the recent
 * authentication of the session) and imports the shared authentication and rate-limit guards.
 */
@Module({
  imports: [AuthModule, RateLimitModule, ClientsModule],
  providers: [...PROVIDERS],
  controllers: [OwnershipTransferController, ReceivedOwnershipTransfersController],
})
export class OwnershipTransfersModule {}
