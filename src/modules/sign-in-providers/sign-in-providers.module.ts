import {
  Module,
  RequestMethod,
  type FactoryProvider,
  type MiddlewareConsumer,
  type NestModule,
} from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

import { ClientsModule } from '../../clients/clients.module.js';
import { IdentityServiceClient } from '../../clients/identity-service.client.js';
import { noStore } from '../../presentation/http/middleware/no-store.middleware.js';
import { CLEARED_FEDERATED_RECEIPT_COOKIE } from '../../presentation/http/session/federated-cookies.js';
import { AuthModule } from '../auth/auth.module.js';
import { RateLimitModule } from '../rate-limit/rate-limit.module.js';
import type { SignInProviderRegistry } from './application/ports/outbound/identity/sign-in-providers/sign-in-provider-registry.port.js';
import { FinishSignInProviderLink } from './application/use-cases/commands/sign-in-providers/finish-sign-in-provider-link/finish-sign-in-provider-link.use-case.js';
import { StartSignInProviderLink } from './application/use-cases/commands/sign-in-providers/start-sign-in-provider-link/start-sign-in-provider-link.use-case.js';
import { UnlinkSignInProvider } from './application/use-cases/commands/sign-in-providers/unlink-sign-in-provider/unlink-sign-in-provider.use-case.js';
import { ListEnabledSignInProviders } from './application/use-cases/queries/sign-in-providers/list-enabled-sign-in-providers/list-enabled-sign-in-providers.use-case.js';
import { ListLinkedSignInProviders } from './application/use-cases/queries/sign-in-providers/list-linked-sign-in-providers/list-linked-sign-in-providers.use-case.js';
import { createSignInProviderRegistryAdapter } from './infrastructure/adapters/identity/sign-in-provider-registry.adapter.js';
import { EnabledSignInProvidersController } from './presentation/http/controllers/sign-in-providers/enabled-sign-in-providers.controller.js';
import { LinkedSignInProvidersController } from './presentation/http/controllers/sign-in-providers/linked-sign-in-providers.controller.js';

/** Injection token of the `SignInProviderRegistry` port. */
const SIGN_IN_PROVIDER_REGISTRY: unique symbol = Symbol('SignInProviderRegistry');

/** The port of the capability bound to its adapter, and the use cases bound to the port. */
const PROVIDERS: readonly FactoryProvider[] = [
  {
    provide: SIGN_IN_PROVIDER_REGISTRY,
    inject: [IdentityServiceClient],
    useFactory: createSignInProviderRegistryAdapter,
  },
  ...(
    [
      ListEnabledSignInProviders,
      ListLinkedSignInProviders,
      StartSignInProviderLink,
      FinishSignInProviderLink,
      UnlinkSignInProvider,
    ] as const
  ).map((useCase): FactoryProvider => ({
    provide: useCase,
    inject: [SIGN_IN_PROVIDER_REGISTRY],
    useFactory: (registry: SignInProviderRegistry) => new useCase(registry),
  })),
];

/** The link start and finish, whose answers are `private, no-store` (set by the gateway application). */
const LINKING_ROUTES = [
  { path: 'v1/me/sign-in-providers/linking', method: RequestMethod.POST },
  { path: 'v1/me/sign-in-providers/linking/finish', method: RequestMethod.POST },
] as const;

/** Expires the federated receipt cookie before the guards, so that every outcome clears it. */
function clearFederatedReceipt(_request: Request, response: Response, next: NextFunction): void {
  response.setHeader('Set-Cookie', CLEARED_FEDERATED_RECEIPT_COOKIE);
  next();
}

/**
 * The routes of the tag `sign-in-providers` of `openapi/public/auth.yaml`:
 * `GET /v1/auth/sign-in-providers` and the routes under `/v1/me/sign-in-providers`. The
 * capability owns its port to identity-service and imports the shared authentication and
 * rate-limit guards and the federated cookies of `auth`. Every answer, errors included, carries
 * `Cache-Control: no-store`; the link start and finish carry `private, no-store`, which the
 * gateway application sets on their paths before any parser. The finish expires the receipt
 * cookie before its guards, so a refused request clears it too.
 */
@Module({
  imports: [AuthModule, RateLimitModule, ClientsModule],
  providers: [...PROVIDERS],
  controllers: [EnabledSignInProvidersController, LinkedSignInProvidersController],
})
export class SignInProvidersModule implements NestModule {
  // #region Methods
  /** Applies `noStore` to the routes but the link ones, and clears the receipt on the finish. */
  public configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(noStore)
      .exclude(...LINKING_ROUTES)
      .forRoutes(EnabledSignInProvidersController, LinkedSignInProvidersController);
    consumer.apply(clearFederatedReceipt).forRoutes(LINKING_ROUTES[1]);
  }
  // #endregion
}
