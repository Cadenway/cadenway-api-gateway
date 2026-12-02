import { Module } from '@nestjs/common';

import { BillingServiceClient } from '../../clients/billing-service.client.js';
import { ClientsModule } from '../../clients/clients.module.js';
import { OrganizationServiceClient } from '../../clients/organization-service.client.js';
import { AuthModule } from '../auth/auth.module.js';
import { RateLimitModule } from '../rate-limit/rate-limit.module.js';
import type { SubscriptionPort } from './application/ports/outbound/billing/subscription/subscription.port.js';
import type { StripeWebhookPort } from './application/ports/outbound/billing/stripe-webhook/stripe-webhook.port.js';
import type { PaymentsPort } from './application/ports/outbound/billing/payments/payments.port.js';
import type { PlansPort } from './application/ports/outbound/billing/plans/plans.port.js';
import type { SubscriptionChangesPort } from './application/ports/outbound/billing/subscription-changes/subscription-changes.port.js';
import { CancelPlanChange } from './application/use-cases/commands/billing/cancel-plan-change/cancel-plan-change.use-case.js';
import { CancelSeatChange } from './application/use-cases/commands/billing/cancel-seat-change/cancel-seat-change.use-case.js';
import { OpenPortal } from './application/use-cases/commands/billing/open-portal/open-portal.use-case.js';
import { SchedulePlanChange } from './application/use-cases/commands/billing/schedule-plan-change/schedule-plan-change.use-case.js';
import { StartCheckout } from './application/use-cases/commands/billing/start-checkout/start-checkout.use-case.js';
import { SubmitSalesRequest } from './application/use-cases/commands/billing/submit-sales-request/submit-sales-request.use-case.js';
import { UpdateSeats } from './application/use-cases/commands/billing/update-seats/update-seats.use-case.js';
import { ListInvoices } from './application/use-cases/queries/billing/list-invoices/list-invoices.use-case.js';
import { ListPlans } from './application/use-cases/queries/billing/list-plans/list-plans.use-case.js';
import { ReceiveStripeWebhook } from './application/use-cases/commands/billing/receive-stripe-webhook/receive-stripe-webhook.use-case.js';
import { GetSubscription } from './application/use-cases/queries/billing/get-subscription/get-subscription.use-case.js';
import { GetSubscriptionDetails } from './application/use-cases/queries/billing/get-subscription-details/get-subscription-details.use-case.js';
import type { UsagePort } from './application/ports/outbound/billing/usage/usage.port.js';
import { GetUsage } from './application/use-cases/queries/billing/get-usage/get-usage.use-case.js';
import { createUsageAdapter } from './infrastructure/adapters/billing/usage.adapter.js';
import { UsageController } from './presentation/http/controllers/billing/usage.controller.js';
import { createSubscriptionAdapter } from './infrastructure/adapters/billing/subscription.adapter.js';
import { createStripeWebhookAdapter } from './infrastructure/adapters/billing/stripe-webhook.adapter.js';
import { createPaymentsAdapter } from './infrastructure/adapters/billing/payments.adapter.js';
import { createPlansAdapter } from './infrastructure/adapters/billing/plans.adapter.js';
import { createSubscriptionChangesAdapter } from './infrastructure/adapters/billing/subscription-changes.adapter.js';
import { SubscriptionController } from './presentation/http/controllers/billing/subscription.controller.js';
import { StripeWebhookController } from './presentation/http/controllers/billing/stripe-webhook.controller.js';
import { PaymentsController } from './presentation/http/controllers/billing/payments.controller.js';
import { PlansController } from './presentation/http/controllers/billing/plans.controller.js';
import { SubscriptionChangesController } from './presentation/http/controllers/billing/subscription-changes.controller.js';

const SUBSCRIPTION = Symbol('SUBSCRIPTION');
const STRIPE_WEBHOOK = Symbol('STRIPE_WEBHOOK');
const PAYMENTS = Symbol('PAYMENTS');
const PLANS = Symbol('PLANS');
const SUBSCRIPTION_CHANGES = Symbol('SUBSCRIPTION_CHANGES');
const USAGE = Symbol('USAGE');

/** Composes the owner-authorized billing routes, the plan catalog and their source clients. */
@Module({
  imports: [AuthModule, RateLimitModule, ClientsModule],
  controllers: [
    SubscriptionController,
    UsageController,
    SubscriptionChangesController,
    PlansController,
    StripeWebhookController,
    PaymentsController,
  ],
  providers: [
    {
      provide: PAYMENTS,
      inject: [OrganizationServiceClient, BillingServiceClient],
      useFactory: createPaymentsAdapter,
    },
    {
      provide: StartCheckout,
      inject: [PAYMENTS],
      useFactory: (payments: PaymentsPort): StartCheckout => new StartCheckout(payments),
    },
    {
      provide: ListInvoices,
      inject: [PAYMENTS],
      useFactory: (payments: PaymentsPort): ListInvoices => new ListInvoices(payments),
    },
    {
      provide: OpenPortal,
      inject: [PAYMENTS],
      useFactory: (payments: PaymentsPort): OpenPortal => new OpenPortal(payments),
    },
    {
      provide: SubmitSalesRequest,
      inject: [PAYMENTS],
      useFactory: (payments: PaymentsPort): SubmitSalesRequest => new SubmitSalesRequest(payments),
    },
    {
      provide: PLANS,
      inject: [BillingServiceClient],
      useFactory: createPlansAdapter,
    },
    {
      provide: ListPlans,
      inject: [PLANS],
      useFactory: (plans: PlansPort): ListPlans => new ListPlans(plans),
    },
    {
      provide: SUBSCRIPTION_CHANGES,
      inject: [OrganizationServiceClient, BillingServiceClient],
      useFactory: createSubscriptionChangesAdapter,
    },
    {
      provide: GetSubscriptionDetails,
      inject: [SUBSCRIPTION_CHANGES],
      useFactory: (changes: SubscriptionChangesPort): GetSubscriptionDetails =>
        new GetSubscriptionDetails(changes),
    },
    {
      provide: UpdateSeats,
      inject: [SUBSCRIPTION_CHANGES],
      useFactory: (changes: SubscriptionChangesPort): UpdateSeats => new UpdateSeats(changes),
    },
    {
      provide: CancelSeatChange,
      inject: [SUBSCRIPTION_CHANGES],
      useFactory: (changes: SubscriptionChangesPort): CancelSeatChange =>
        new CancelSeatChange(changes),
    },
    {
      provide: SchedulePlanChange,
      inject: [SUBSCRIPTION_CHANGES],
      useFactory: (changes: SubscriptionChangesPort): SchedulePlanChange =>
        new SchedulePlanChange(changes),
    },
    {
      provide: CancelPlanChange,
      inject: [SUBSCRIPTION_CHANGES],
      useFactory: (changes: SubscriptionChangesPort): CancelPlanChange =>
        new CancelPlanChange(changes),
    },
    {
      provide: STRIPE_WEBHOOK,
      inject: [BillingServiceClient],
      useFactory: createStripeWebhookAdapter,
    },
    {
      provide: ReceiveStripeWebhook,
      inject: [STRIPE_WEBHOOK],
      useFactory: (webhook: StripeWebhookPort): ReceiveStripeWebhook =>
        new ReceiveStripeWebhook(webhook),
    },
    {
      provide: USAGE,
      inject: [OrganizationServiceClient, BillingServiceClient],
      useFactory: createUsageAdapter,
    },
    {
      provide: GetUsage,
      inject: [USAGE],
      useFactory: (usage: UsagePort): GetUsage => new GetUsage(usage),
    },
    {
      provide: SUBSCRIPTION,
      inject: [OrganizationServiceClient, BillingServiceClient],
      useFactory: createSubscriptionAdapter,
    },
    {
      provide: GetSubscription,
      inject: [SUBSCRIPTION],
      useFactory: (subscription: SubscriptionPort): GetSubscription =>
        new GetSubscription(subscription),
    },
  ],
})
export class BillingModule {}
