import { HealthModule, redisIndicator, type HealthModuleOptions } from '@cadenway/nest-common';
import { ResilientRedisClient } from '@cadenway/nest-common/redis';
import { MessagingModule } from '@cadenway/nest-messaging';
import { Module, type DynamicModule, type Type } from '@nestjs/common';

import type { AppConfig } from './config/app-config.js';
import { RedisModule } from './infrastructure/redis/redis.module.js';
import { FavoritesModule } from './modules/favorites/favorites.module.js';
import { SavedViewsModule } from './modules/saved-views/saved-views.module.js';
import { TaskTemplatesModule } from './modules/task-templates/task-templates.module.js';
import { DependenciesModule } from './modules/dependencies/dependencies.module.js';
import { WatchersModule } from './modules/watchers/watchers.module.js';
import { CommentsModule } from './modules/comments/comments.module.js';
import { AccessModule } from './modules/access/access.module.js';
import { ApiTokensModule } from './modules/api-tokens/api-tokens.module.js';
import { ArchivesModule } from './modules/archives/archives.module.js';
import { AuthRoutesModule } from './modules/auth-routes/auth-routes.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { BillingModule } from './modules/billing/billing.module.js';
import { AutomationsModule } from './modules/automations/automations.module.js';
import { DocumentsModule } from './modules/documents/documents.module.js';
import { AuditLogModule } from './modules/audit-log/audit-log.module.js';
import { InvitationLinksModule } from './modules/invitation-links/invitation-links.module.js';
import { InvitationsModule } from './modules/invitations/invitations.module.js';
import { OwnershipTransfersModule } from './modules/ownership-transfers/ownership-transfers.module.js';
import { InboxModule } from './modules/inbox/inbox.module.js';
import { ListsModule } from './modules/lists/lists.module.js';
import { MembersModule } from './modules/members/members.module.js';
import { MeRoutesModule } from './modules/me/me.module.js';
import { NotificationPreferencesModule } from './modules/notification-preferences/notification-preferences.module.js';
import { OrganizationsModule } from './modules/organizations/organizations.module.js';
import { ProfileMediaModule } from './modules/profile-media/profile-media.module.js';
import { RealtimeTicketsModule } from './modules/realtime-tickets/realtime-tickets.module.js';
import { RemindersModule } from './modules/reminders/reminders.module.js';
import { SearchModule } from './modules/search/search.module.js';
import { SessionsModule } from './modules/sessions/sessions.module.js';
import { SiteModule } from './modules/site/site.module.js';
import { SpacesModule } from './modules/spaces/spaces.module.js';
import { TasksModule } from './modules/tasks/tasks.module.js';
import { TrashModule } from './modules/trash/trash.module.js';
import { TwoStepVerificationModule } from './modules/two-step-verification/two-step-verification.module.js';
import { WebhooksModule } from './modules/webhooks/webhooks.module.js';

/**
 * Constant ROUTE_MODULES
 *
 * @description
 * The modules of the public routes, in the order they are registered: `AppModule` imports them,
 * and the route tests serve the same list with the internal services faked, so a route module
 * added here is tested as it is served.
 *
 * @type {readonly Type[]}
 */
export const ROUTE_MODULES: readonly Type[] = [
  AuthModule,
  AuthRoutesModule,
  MeRoutesModule,
  NotificationPreferencesModule,
  InboxModule,
  BillingModule,
  AutomationsModule,
  DocumentsModule,
  SearchModule,
  WebhooksModule,
  SiteModule,
  RemindersModule,
  RealtimeTicketsModule,
  SessionsModule,
  TwoStepVerificationModule,
  OrganizationsModule,
  MembersModule,
  ProfileMediaModule,
  InvitationsModule,
  InvitationLinksModule,
  OwnershipTransfersModule,
  AuditLogModule,
  ApiTokensModule,
  SpacesModule,
  ListsModule,
  TasksModule,
  CommentsModule,
  WatchersModule,
  DependenciesModule,
  TaskTemplatesModule,
  SavedViewsModule,
  FavoritesModule,
  AccessModule,
  ArchivesModule,
  TrashModule,
];

/**
 * Constant SHUTDOWN_DELAY_MS
 *
 * @description
 * How long the stop keeps serving with readiness at 503 before it closes the listener, in
 * milliseconds.
 *
 * Traefik routes to the containers Docker reports healthy and learns about them through Docker
 * events, applied at most every 2 seconds (its default provider throttle, which cadenway-ops does
 * not change). During a rolling update the GitOps agent stops the old container as soon as the new
 * one is healthy (it polls every 2 seconds): for up to 2 seconds more Traefik may still route only
 * to the old one. Three seconds keep it answering through that window. Readiness itself does not
 * take the instance out of Traefik: the container healthcheck needs five failed probes ten seconds
 * apart, longer than the 30 seconds the agent gives a stop; Traefik drops the instance when it
 * exits. The delay stays well under the 10 second default grace period of Docker.
 *
 * @type {number}
 */
export const SHUTDOWN_DELAY_MS: number = 3000;

/**
 * Class AppModule
 *
 * @description
 * Root module of the gateway, wrapped by `createApplication` of `@cadenway/nest-common`, which
 * adds the logs, the error format, the validation pipe, the interceptors, the body limit and the
 * request deadline.
 *
 * - `CONFIG` is not provided here: `createGatewayApplication` hands the configuration that
 *   `main.ts` validated once to `createApplication` (`provideConfig: true`), which provides it
 *   globally. Importing this module reads nothing.
 * - Route capabilities import technical clients and bind their own ports.
 * - `ROUTE_MODULES` serve the public routes: `AuthRoutesModule`, `MeRoutesModule`,
 *   `SessionsModule` and `TwoStepVerificationModule` (the routes of `openapi/public/auth.yaml`),
 *   `OrganizationsModule`
 *   (`organizations.yaml`), `MembersModule` and `InvitationsModule` (`members.yaml`),
 *   `ApiTokensModule` (`api-tokens.yaml`), `SpacesModule`, `ListsModule` and `TasksModule`
 *   (`spaces.yaml`, `lists.yaml`, `tasks.yaml`), `AccessModule` (`access.yaml`), `ArchivesModule`
 *   (`archives.yaml`) and `TrashModule` (`trash.yaml`). Each applies the credential guard of `auth` and the
 *   rate limit of `rate-limit`.
 * - `RedisModule` opens the Redis connection of the rate-limit counters.
 * - `HealthModule` serves `GET /health/live`, which checks nothing, and `GET /health/ready`, which
 *   answers 503 while Redis does not answer `PING` within one second, and from the start of the
 *   stop (see `SHUTDOWN_DELAY_MS`). Both are what the container healthcheck and the deployment
 *   probe.
 *
 * The broker connection is not part of this class: `appModule` adds it when usage metering is
 * on. Public HTTP capabilities under `src/modules/` register here as they are created.
 */
@Module({
  imports: [
    RedisModule,
    HealthModule.forRootAsync({
      imports: [RedisModule],
      inject: [ResilientRedisClient],
      useFactory: (redis: ResilientRedisClient): HealthModuleOptions => ({
        indicators: [redisIndicator(redis)],
        shutdownDelayMs: SHUTDOWN_DELAY_MS,
      }),
    }),
    ...ROUTE_MODULES,
  ],
})
export class AppModule {}

/**
 * Constant API_USAGE_PUBLISH_TIMEOUT_MS
 *
 * @description
 * How long one publication of a usage record waits for the JetStream acknowledgement, in
 * milliseconds. Shorter than the 5 seconds of the kit so that the shutdown flush, bounded at 3
 * seconds, can still retry a record once.
 *
 * @type {number}
 */
export const API_USAGE_PUBLISH_TIMEOUT_MS: number = 2000;

/**
 * Function appModule
 *
 * @description
 * The root module `main.ts` serves: `AppModule`, plus the global `MessagingModule` of
 * `@cadenway/nest-messaging` when `API_USAGE_METERING_ENABLED` is `true`. The connection uses the
 * `api-gateway` NATS user of cadenway-ops (`NATS_USER`, `NATS_PASSWORD`), which may publish
 * `evt.api-usage.>` only; the gateway subscribes to nothing. While metering is on, the gateway
 * waits for NATS and checks that the `EVENTS` stream exists before it listens, as every backend
 * of the kit does; readiness does not follow NATS afterwards, because a broker outage only delays
 * the usage records (they stay pending in memory) and must not take the public API down. Metering
 * off, no NATS connection is opened and the gateway starts without a broker.
 *
 * @param {Readonly<AppConfig>} config - Validated configuration of the gateway.
 * @returns {DynamicModule} The root module.
 * @throws {Error} When metering is on without `NATS_URL`, which the configuration refuses first.
 */
export function appModule(config: Readonly<AppConfig>): DynamicModule {
  if (!config.API_USAGE_METERING_ENABLED) {
    return { module: AppModule };
  }
  if (config.NATS_URL === undefined) {
    throw new Error('NATS_URL is required while API_USAGE_METERING_ENABLED is true.');
  }
  return {
    module: AppModule,
    imports: [
      MessagingModule.forRoot({
        service: 'api-gateway',
        servers: config.NATS_URL,
        ...(config.NATS_USER === undefined ? {} : { user: config.NATS_USER }),
        ...(config.NATS_PASSWORD === undefined ? {} : { password: config.NATS_PASSWORD }),
        publishTimeoutMs: API_USAGE_PUBLISH_TIMEOUT_MS,
      }),
    ],
  };
}
