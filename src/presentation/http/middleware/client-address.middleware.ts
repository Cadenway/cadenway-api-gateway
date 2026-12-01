import type { NextFunction, Request, Response } from 'express';

import { runWithClientAddress } from '../../../infrastructure/http/client-address-context.js';
import { toClientAddress } from '../mappers/client-address.mapper.js';

/**
 * Function forwardClientAddress
 *
 * @description
 * Keeps the trusted client address of the request (`toClientAddress`: `request.ip` behind the one
 * trusted proxy hop) for the rest of the request, so that the calls it relays to
 * organization-service send it in `X-Forwarded-For` for the audit log. Registered after the body
 * parsers, whose callbacks would otherwise run outside the store.
 *
 * @param {Request} request - Incoming request.
 * @param {Response} _response - Response of the request.
 * @param {NextFunction} next - Continues with the route.
 */
export function forwardClientAddress(
  request: Request,
  _response: Response,
  next: NextFunction,
): void {
  let address: string | undefined;
  try {
    address = toClientAddress(request);
  } catch {
    address = undefined;
  }
  runWithClientAddress(address, next);
}
