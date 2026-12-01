import {
  getOrganizationContext,
  type InternalRequestInit,
  type InternalTokenClaims,
} from '@cadenway/nest-common';
import { trace } from '@opentelemetry/api';

/**
 * Function accountClaims
 *
 * @description
 * Claims of a call made for the verified user of the request whatever their current
 * organization, for an internal route whose token is "actor `user`, no organization": the routes
 * of the proposed owner of a transfer and the acceptance of an invitation link of
 * organization-service, the recent authentication of a session at identity-service. The actor and
 * scopes come from the verified context; the organization and role it may hold are left out, so
 * that a selected organization never reaches these calls. The trace id of the request is kept.
 *
 * @param {string} operation - `operationId` of the call, for the error of a missing context.
 * @returns {InternalRequestInit} The options that make the internal HTTP client sign these claims.
 * @throws {Error} Without a verified user in the context: a programming error.
 */
export function accountClaims(operation: string): InternalRequestInit {
  const context = getOrganizationContext();
  if (context?.actor.type !== 'user') {
    throw new Error(`${operation} needs the verified user of the request.`);
  }
  const traceId: string | undefined = trace.getActiveSpan()?.spanContext().traceId;
  const claims: InternalTokenClaims = {
    actor: context.actor,
    organizationId: null,
    role: null,
    scopes: [...context.scopes],
    ...(traceId === undefined ? {} : { traceId }),
  };
  return { claims };
}
