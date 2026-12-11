import { Module } from '@nestjs/common';

import { ClientsModule } from '../../clients/clients.module.js';
import { RedisModule } from '../../infrastructure/redis/redis.module.js';
import { ApiUsageModule } from '../api-usage/api-usage.module.js';
import { apiCallMeterProvider } from './composition/providers/adapters/requests/api-call-meter.provider.js';
import { apiCallsQuotaProvider } from './composition/providers/adapters/requests/api-calls-quota.provider.js';
import { checkApiCallsQuotaProvider } from './composition/providers/use-cases/requests/check-api-calls-quota.provider.js';
import { meterApiCallProvider } from './composition/providers/use-cases/requests/meter-api-call.provider.js';
import { CheckApiCallsQuota } from './public/requests/check-api-calls-quota.js';
import { MeterApiCall } from './public/requests/meter-api-call.js';
import { addressPseudonymizerProvider } from './composition/providers/adapters/addresses/address-pseudonymizer.provider.js';
import { anonymousRequestCounterProvider } from './composition/providers/adapters/addresses/anonymous-request-counter.provider.js';
import { bearerFailureCounterProvider } from './composition/providers/adapters/addresses/bearer-failure-counter.provider.js';
import { requestCounterProvider } from './composition/providers/adapters/requests/request-counter.provider.js';
import {
  admitIntrospectionProvider,
  introspectionCounterProvider,
} from './composition/providers/use-cases/addresses/admit-introspection.provider.js';
import { checkBearerFailuresProvider } from './composition/providers/use-cases/addresses/check-bearer-failures.provider.js';
import { countAnonymousRequestProvider } from './composition/providers/use-cases/addresses/count-anonymous-request.provider.js';
import { countDesktopHandoffRedemptionProvider } from './composition/providers/use-cases/addresses/count-desktop-handoff-redemption.provider.js';
import { desktopHandoffRedemptionCounterProvider } from './composition/providers/adapters/addresses/desktop-handoff-redemption-counter.provider.js';
import { countIntakeRequestProvider } from './composition/providers/use-cases/addresses/count-intake-request.provider.js';
import { countWebhookRequestProvider } from './composition/providers/use-cases/addresses/count-webhook-request.provider.js';
import { countSiteRequestProvider } from './composition/providers/use-cases/addresses/count-site-request.provider.js';
import { countBearerFailureProvider } from './composition/providers/use-cases/addresses/count-bearer-failure.provider.js';
import { countRequestProvider } from './composition/providers/use-cases/requests/count-request.provider.js';
import { AdmitIntrospection } from './public/addresses/admit-introspection.js';
import { CheckBearerFailures } from './public/addresses/check-bearer-failures.js';
import { CountAnonymousRequest } from './public/addresses/count-anonymous-request.js';
import { CountIntakeRequest } from './public/addresses/count-intake-request.js';
import { CountDesktopHandoffRedemption } from './public/addresses/count-desktop-handoff-redemption.js';
import { DesktopHandoffRedemptionRateLimitGuard } from './public/requests/desktop-handoff-redemption-rate-limit-guard.js';
import { CountBearerFailure } from './public/addresses/count-bearer-failure.js';
import { CountRequest } from './public/requests/count-request.js';
import { RateLimitGuard } from './public/requests/rate-limit-guard.js';
import { IntakeRateLimitGuard } from './public/requests/intake-rate-limit-guard.js';
import { WebhookRateLimitGuard } from './public/requests/webhook-rate-limit-guard.js';
import { CountWebhookRequest } from './public/addresses/count-webhook-request.js';
import { SiteRateLimitGuard } from './public/requests/site-rate-limit-guard.js';
import { CountSiteRequest } from './public/addresses/count-site-request.js';

/**
 * Class RateLimitModule
 *
 * @description
 * The rate limits of the gateway, counted on the shared Redis of `RedisModule`: 600 requests per
 * minute per session or personal API token, 60 per minute per client address for the requests
 * without a credential, 10 desktop handoff redemptions per minute per client address, and 10 failed bearer-token authentications per minute per client address.
 * A personal API token request the per-minute limit admits is refused once its organization has
 * used its monthly API call allowance (read from Billing through `ClientsModule` while
 * `API_CALLS_QUOTA_ENFORCED` is on), and otherwise metered for that allowance through
 * `ApiUsageModule`. Exports `RateLimitGuard` for the route modules, with the `CountRequest`,
 * `CountAnonymousRequest`, `CheckApiCallsQuota` and `MeterApiCall` use cases it needs (a module
 * that applies the guard instantiates it in its own injector), and `CheckBearerFailures` and `CountBearerFailure` for the credential
 * guard of `auth`.
 */
@Module({
  imports: [RedisModule, ApiUsageModule, ClientsModule],
  providers: [
    requestCounterProvider,
    anonymousRequestCounterProvider,
    bearerFailureCounterProvider,
    introspectionCounterProvider,
    admitIntrospectionProvider,
    addressPseudonymizerProvider,
    countRequestProvider,
    countAnonymousRequestProvider,
    apiCallMeterProvider,
    meterApiCallProvider,
    apiCallsQuotaProvider,
    checkApiCallsQuotaProvider,
    countIntakeRequestProvider,
    desktopHandoffRedemptionCounterProvider,
    countDesktopHandoffRedemptionProvider,
    countWebhookRequestProvider,
    countSiteRequestProvider,
    checkBearerFailuresProvider,
    countBearerFailureProvider,
    RateLimitGuard,
    IntakeRateLimitGuard,
    WebhookRateLimitGuard,
    SiteRateLimitGuard,
    DesktopHandoffRedemptionRateLimitGuard,
  ],
  exports: [
    AdmitIntrospection,
    RateLimitGuard,
    CountRequest,
    CountAnonymousRequest,
    MeterApiCall,
    CheckApiCallsQuota,
    CountIntakeRequest,
    IntakeRateLimitGuard,
    CountDesktopHandoffRedemption,
    DesktopHandoffRedemptionRateLimitGuard,
    WebhookRateLimitGuard,
    CountWebhookRequest,
    CountSiteRequest,
    SiteRateLimitGuard,
    CheckBearerFailures,
    CountBearerFailure,
  ],
})
export class RateLimitModule {}
