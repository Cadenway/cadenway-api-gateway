import { ResilientRedisClient } from '@cadenway/nest-common/redis';
import type { FactoryProvider } from '@nestjs/common';

import type { RequestCounter } from '../../../../application/ports/outbound/counters/requests/request-counter.port.js';
import { DESKTOP_HANDOFF_REDEMPTION_COUNTER } from '../../../tokens/addresses/desktop-handoff-redemption-counter.token.js';
import {
  RedisRequestCounter,
  type RequestQuota,
} from '../../../../infrastructure/adapters/redis/redis-request-counter.adapter.js';

/**
 * The quota of `POST /v1/auth/desktop/handoffs/redemption` per client address, as the public
 * contract sets it: 10 redemptions per minute. A counter waits 100 milliseconds at most for
 * Redis, as the others do; the request is then counted in memory.
 */
export const DESKTOP_HANDOFF_REDEMPTION_QUOTA: RequestQuota = Object.freeze({
  limit: 'desktop-handoff-redemption',
  requests: 10,
  windowSeconds: 60,
  storeTimeoutMs: 100,
});

/** Binds the counter of the desktop handoff redemptions to the Redis counters of the gateway. */
export const desktopHandoffRedemptionCounterProvider: FactoryProvider<RequestCounter> = {
  provide: DESKTOP_HANDOFF_REDEMPTION_COUNTER,
  inject: [ResilientRedisClient],
  useFactory: (redis: ResilientRedisClient): RequestCounter =>
    new RedisRequestCounter(redis, DESKTOP_HANDOFF_REDEMPTION_QUOTA),
};
