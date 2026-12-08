import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Type ResponseObserver
 *
 * @description
 * Receives each response an observed internal call gets, error answers included, before the
 * internal HTTP client of `@cadenway/nest-common` reads its body. It must only read the status
 * and the headers: the body belongs to the client.
 *
 * @type {(response: Response) => void}
 */
export type ResponseObserver = (response: Response) => void;

/**
 * Constant storage
 *
 * @description
 * The observer of the internal call being made, kept across the awaits of the internal HTTP
 * client (token signing, circuit breaker) as `@cadenway/nest-common` keeps the deadline of the
 * request.
 *
 * @type {AsyncLocalStorage<ResponseObserver>}
 */
const storage: AsyncLocalStorage<ResponseObserver> = new AsyncLocalStorage<ResponseObserver>();

/**
 * Function observeResponses
 *
 * @description
 * Runs one internal call with an observer of its responses. The internal HTTP client throws a
 * client error as a problem without the headers of the answer; a route whose contract gives those
 * headers a meaning (the `Idempotency-Key-Status` and `Retry-After` of a keyed organization
 * creation) reads them here. Only the calls made by `work`, through a fetch built by
 * `observingFetch`, are observed; concurrent requests each see their own calls.
 *
 * @param {ResponseObserver} observer - Receives each response of the call.
 * @param {() => Promise<TResult>} work - The call.
 * @returns {Promise<TResult>} What the call resolved with.
 */
export function observeResponses<TResult>(
  observer: ResponseObserver,
  work: () => Promise<TResult>,
): Promise<TResult> {
  return storage.run(observer, work);
}

/**
 * Function observingFetch
 *
 * @description
 * The fetch implementation of an internal HTTP client whose calls may be observed: it calls
 * `base`, hands the response to the observer of the current call, if any, and returns it
 * unchanged. Calls made outside `observeResponses` are not affected.
 *
 * @param {typeof fetch} base - Fetch to call; the global `fetch`, read at each call, by default.
 * @returns {typeof fetch} The observing fetch.
 */
export function observingFetch(
  base: typeof fetch = (input: string | URL | Request, init?: RequestInit) => fetch(input, init),
): typeof fetch {
  return async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const response: Response = await base(input, init);
    storage.getStore()?.(response);
    return response;
  };
}
