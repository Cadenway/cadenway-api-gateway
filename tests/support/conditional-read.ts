import type request from 'supertest';
import { expect } from 'vitest';

/**
 * Sends one read of a route with the extra request headers given, and returns the response
 * already checked against the public contract.
 */
export type SendRead = (headers: Readonly<Record<string, string>>) => Promise<request.Response>;

/**
 * Checks that a public read answers a conditional request in full, never `304`: once with the
 * `ETag` it just returned in `If-None-Match` and a later `If-Modified-Since`, once with
 * `If-None-Match: *`. Each answer is a `200` with the same body, `ETag` and `Cache-Control` as the
 * unconditional read. The fakes must answer the same representation each time.
 *
 * @param send - Sends the read with extra headers.
 * @returns The unconditional response.
 */
export async function expectFullConditionalReads(send: SendRead): Promise<request.Response> {
  const first: request.Response = await send({});
  expect(first.status, JSON.stringify(first.body)).toBe(200);
  const etag: unknown = first.headers.etag;
  const conditions: Readonly<Record<string, string>>[] = [{ 'If-None-Match': '*' }];
  if (typeof etag === 'string') {
    conditions.unshift({
      'If-None-Match': etag,
      'If-Modified-Since': new Date(Date.now() + 86_400_000).toUTCString(),
    });
  }
  for (const headers of conditions) {
    const again: request.Response = await send(headers);
    expect(again.status, JSON.stringify(headers)).toBe(200);
    expect(again.body).toEqual(first.body);
    expect(again.headers.etag).toBe(etag);
    expect(again.headers['cache-control']).toBe(first.headers['cache-control']);
  }
  return first;
}
