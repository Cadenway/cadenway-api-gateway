import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';

import { isNode, PUBLIC_AUTH_SPEC_PATH } from '../../../../tests/support/public-contract.js';
import { unconditionalRead } from './unconditional-read.middleware.js';

const CONDITIONAL_HEADERS = {
  'if-none-match': '"3"',
  'if-modified-since': 'Sat, 28 Nov 2026 15:31:00 GMT',
  'if-match': '"3"',
} as const;

/** Runs the middleware on a request of the method and returns its remaining headers. */
function headersAfter(method: string): Readonly<Record<string, unknown>> {
  const request = { method, headers: { ...CONDITIONAL_HEADERS } } as unknown as Request;
  const next: NextFunction = vi.fn();
  unconditionalRead(request, {} as Response, next);
  expect(next).toHaveBeenCalledWith();
  return request.headers;
}

describe('unconditionalRead', () => {
  it.each(['GET', 'HEAD'])(
    'removes the cache validators of a %s and keeps If-Match',
    (method: string) => {
      expect(headersAfter(method)).toEqual({ 'if-match': '"3"' });
    },
  );

  it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'QUERY'])(
    'leaves the conditional headers of a %s unchanged',
    (method: string) => {
      expect(headersAfter(method)).toEqual(CONDITIONAL_HEADERS);
    },
  );

  it('is only safe while no installed public read declares 304', () => {
    const directory: string = dirname(PUBLIC_AUTH_SPEC_PATH);
    const reads304: string[] = [];
    for (const name of readdirSync(directory).filter((file: string) => file.endsWith('.yaml'))) {
      const spec: unknown = parse(readFileSync(join(directory, name), 'utf8'));
      const paths: unknown = isNode(spec) ? spec.paths : undefined;
      for (const [path, item] of Object.entries(isNode(paths) ? paths : {})) {
        for (const method of ['get', 'head']) {
          const operation: unknown = isNode(item) ? item[method] : undefined;
          const responses: unknown = isNode(operation) ? operation.responses : undefined;
          if (isNode(responses) && '304' in responses) reads304.push(`${method} ${path}`);
        }
      }
    }

    expect(readdirSync(directory).length).toBeGreaterThan(0);
    expect(reads304).toEqual([]);
  });
});
