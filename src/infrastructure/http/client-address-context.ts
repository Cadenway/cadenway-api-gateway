import { AsyncLocalStorage } from 'node:async_hooks';
import { isIP } from 'node:net';

/**
 * Constant storage
 *
 * @description
 * The trusted client address of the request being served, kept for the internal calls it makes,
 * as `@cadenway/nest-common` keeps the deadline and the request id of the request.
 *
 * @type {AsyncLocalStorage<string>}
 */
const storage: AsyncLocalStorage<string> = new AsyncLocalStorage<string>();

/**
 * Function runWithClientAddress
 *
 * @description
 * Runs the rest of a request with its trusted client address. A value that is not one IPv4 or
 * IPv6 address is not kept, so that no internal call ever forwards a list or free text.
 *
 * @param {string | undefined} address - The address `toClientAddress` derived from the request.
 * @param {() => TResult} work - The rest of the request.
 * @returns {TResult} What the work returns.
 */
export function runWithClientAddress<TResult>(
  address: string | undefined,
  work: () => TResult,
): TResult {
  return address !== undefined && isIP(address) !== 0 ? storage.run(address, work) : work();
}

/**
 * Function currentClientAddress
 *
 * @description
 * The trusted client address of the request being served, for the `X-Forwarded-For` of the
 * calls relayed to organization-service.
 *
 * @returns {string | undefined} One IP address, or `undefined` outside a request.
 */
export function currentClientAddress(): string | undefined {
  return storage.getStore();
}
