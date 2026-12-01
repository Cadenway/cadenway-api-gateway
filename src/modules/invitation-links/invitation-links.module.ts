import {
  Module,
  RequestMethod,
  type FactoryProvider,
  type MiddlewareConsumer,
  type NestModule,
} from '@nestjs/common';

import { ClientsModule } from '../../clients/clients.module.js';
import { OrganizationServiceClient } from '../../clients/organization-service.client.js';
import { noStore } from '../../presentation/http/middleware/no-store.middleware.js';
import { AuthModule } from '../auth/auth.module.js';
import { RateLimitModule } from '../rate-limit/rate-limit.module.js';
import type { InvitationLinkRegistry } from './application/ports/outbound/organization-service/invitation-links/invitation-link-registry.port.js';
import { CreateInvitationLink } from './application/use-cases/commands/invitation-links/create-invitation-link/create-invitation-link.use-case.js';
import { DisableInvitationLink } from './application/use-cases/commands/invitation-links/disable-invitation-link/disable-invitation-link.use-case.js';
import { RegenerateInvitationLink } from './application/use-cases/commands/invitation-links/regenerate-invitation-link/regenerate-invitation-link.use-case.js';
import { AcceptInvitationLink } from './application/use-cases/commands/joining/accept-invitation-link/accept-invitation-link.use-case.js';
import { GetInvitationLink } from './application/use-cases/queries/invitation-links/get-invitation-link/get-invitation-link.use-case.js';
import { InspectInvitationLink } from './application/use-cases/queries/joining/inspect-invitation-link/inspect-invitation-link.use-case.js';
import { createInvitationLinkRegistryAdapter } from './infrastructure/adapters/organization-service/invitation-link-registry.adapter.js';
import { InvitationLinkJoiningController } from './presentation/http/controllers/joining/invitation-link-joining.controller.js';
import { OrganizationInvitationLinkController } from './presentation/http/controllers/organization-invitation-link/organization-invitation-link.controller.js';

/**
 * Constant INVITATION_LINK_REGISTRY
 *
 * @description
 * Injection token of the `InvitationLinkRegistry` port.
 *
 * @type {unique symbol}
 */
const INVITATION_LINK_REGISTRY: unique symbol = Symbol('InvitationLinkRegistry');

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
    provide: INVITATION_LINK_REGISTRY,
    inject: [OrganizationServiceClient],
    useFactory: createInvitationLinkRegistryAdapter,
  },
  {
    provide: GetInvitationLink,
    inject: [INVITATION_LINK_REGISTRY],
    useFactory: (registry: InvitationLinkRegistry): GetInvitationLink =>
      new GetInvitationLink(registry),
  },
  {
    provide: CreateInvitationLink,
    inject: [INVITATION_LINK_REGISTRY],
    useFactory: (registry: InvitationLinkRegistry): CreateInvitationLink =>
      new CreateInvitationLink(registry),
  },
  {
    provide: DisableInvitationLink,
    inject: [INVITATION_LINK_REGISTRY],
    useFactory: (registry: InvitationLinkRegistry): DisableInvitationLink =>
      new DisableInvitationLink(registry),
  },
  {
    provide: RegenerateInvitationLink,
    inject: [INVITATION_LINK_REGISTRY],
    useFactory: (registry: InvitationLinkRegistry): RegenerateInvitationLink =>
      new RegenerateInvitationLink(registry),
  },
  {
    provide: InspectInvitationLink,
    inject: [INVITATION_LINK_REGISTRY],
    useFactory: (registry: InvitationLinkRegistry): InspectInvitationLink =>
      new InspectInvitationLink(registry),
  },
  {
    provide: AcceptInvitationLink,
    inject: [INVITATION_LINK_REGISTRY],
    useFactory: (registry: InvitationLinkRegistry): AcceptInvitationLink =>
      new AcceptInvitationLink(registry),
  },
];

/**
 * Class InvitationLinksModule
 *
 * @description
 * The invitation link routes of `openapi/public/members.yaml`: the link of the current
 * organization (`/v1/organization/invitation-link`) and joining with a link
 * (`/v1/invitation-links`). The capability owns its port to organization-service and imports the
 * shared authentication, cross-site and rate-limit guards.
 */
@Module({
  imports: [AuthModule, RateLimitModule, ClientsModule],
  providers: [...PROVIDERS],
  controllers: [OrganizationInvitationLinkController, InvitationLinkJoiningController],
})
export class InvitationLinksModule implements NestModule {
  // #region Methods
  /**
   * Method configure
   *
   * @description
   * Applies `noStore` to the inspection of a link, before its guards: its answer depends on a
   * secret. The routes of the current organization get `private, no-store` from the application.
   *
   * @param {MiddlewareConsumer} consumer - Middleware registry of NestJS.
   */
  public configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(noStore)
      .forRoutes({ path: 'v1/invitation-links/inspection', method: RequestMethod.POST });
  }
  // #endregion
}
