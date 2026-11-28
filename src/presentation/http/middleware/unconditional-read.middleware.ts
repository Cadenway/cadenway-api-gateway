import type { NextFunction, Request, Response } from 'express';

/**
 * Function unconditionalRead
 *
 * @description
 * Removes `If-None-Match` and `If-Modified-Since` from every `GET` and `HEAD` before a route
 * answers, so that Express never turns a `2xx` into an undeclared `304`. No public read of the
 * installed contracts declares `304`, and the `ETag` of a read is the `version` of a resource:
 * the same URL and version can be another account's or another organization's representation,
 * and a version does not move when, say, a status message expires. Express also answers
 * `If-None-Match: *` with a `304` for any successful read, with or without an `ETag`.
 *
 * Every read is therefore answered in full. The `ETag` stays on the response for the `If-Match`
 * of a later write, and each route keeps the `Cache-Control` its contract declares. Other methods
 * keep both headers. A public read that declares `304` in a later contract must be exempted here
 * first; the spec of this middleware fails until it is.
 *
 * @param {Request} request - Incoming request.
 * @param {Response} _response - Response of the request.
 * @param {NextFunction} next - Continues with the route.
 */
export function unconditionalRead(request: Request, _response: Response, next: NextFunction): void {
  if (request.method === 'GET' || request.method === 'HEAD') {
    delete request.headers['if-none-match'];
    delete request.headers['if-modified-since'];
  }
  next();
}
