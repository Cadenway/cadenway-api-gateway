/**
 * Constant API_USAGE_EVENT_PUBLISHER
 *
 * @description
 * Injection token of the `BackgroundEventPublisher` of the instance, or `null` while metering is
 * off.
 *
 * @type {unique symbol}
 */
export const API_USAGE_EVENT_PUBLISHER: unique symbol = Symbol('ApiUsageEventPublisher');
