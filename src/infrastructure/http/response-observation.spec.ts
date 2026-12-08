import { setTimeout as delay } from 'node:timers/promises';

import { describe, expect, it, vi } from 'vitest';

import { observeResponses, observingFetch } from './response-observation.js';

/**
 * Function statusFetch
 *
 * @description
 * A fetch that answers the status the URL names (`/418`), after a delay the URL also names
 * (`?after=20`), so that concurrent calls finish in another order than they started.
 *
 * @returns {typeof fetch} The fetch.
 */
function statusFetch(): typeof fetch {
  return async (input: string | URL | Request): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    await delay(Number(url.searchParams.get('after') ?? '0'));
    return new Response(null, { status: Number(url.pathname.slice(1)) });
  };
}

describe('observingFetch', () => {
  it('hands each response of an observed call to its observer, unchanged', async () => {
    const observed: typeof fetch = observingFetch(statusFetch());
    const observer = vi.fn();

    const response: Response = await observeResponses(observer, () =>
      observed('http://service.test/409'),
    );

    expect(response.status).toBe(409);
    expect(observer).toHaveBeenCalledExactlyOnceWith(response);
  });

  it('observes nothing outside observeResponses', async () => {
    const observer = vi.fn();
    const observed: typeof fetch = observingFetch(statusFetch());

    await observeResponses(observer, () => Promise.resolve());
    const response: Response = await observed('http://service.test/201');

    expect(response.status).toBe(201);
    expect(observer).not.toHaveBeenCalled();
  });

  it('keeps the responses of concurrent calls apart', async () => {
    const observed: typeof fetch = observingFetch(statusFetch());
    const first: number[] = [];
    const second: number[] = [];

    await Promise.all([
      observeResponses(
        (response: Response) => first.push(response.status),
        () => observed('http://service.test/404?after=20'),
      ),
      observeResponses(
        (response: Response) => second.push(response.status),
        () => observed('http://service.test/422'),
      ),
    ]);

    expect(first).toEqual([404]);
    expect(second).toEqual([422]);
  });
});
