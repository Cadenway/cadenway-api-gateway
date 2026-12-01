import { getOrganizationContext, ProblemException } from '@cadenway/nest-common';

import type { OrganizationServiceClient } from '../../../../../clients/organization-service.client.js';

/** The `503` codes the public billing operations declare for a failing dependency. */
const ALLOWED_UNAVAILABLE: ReadonlySet<string> = new Set([
  'billing.unavailable',
  'upstream.failed',
  'upstream.unauthorized',
  'upstream.unreachable',
  'upstream.timeout',
  'upstream.unavailable',
  'upstream.circuit-open',
  'upstream.deadline-exceeded',
]);

/** The Organization operation that reads the actor's current membership. */
export type CurrentMembershipReader = Pick<OrganizationServiceClient, 'getOrganization'>;

/**
 * Confirms with Organization, on every request, that the actor is the active owner of the
 * organization of the verified context.
 *
 * @throws {ProblemException} `404 organization.not-found` when the membership is gone,
 *   `403 organization.role-forbidden` for another role, `503 upstream.failed` when Organization
 *   answers for another organization, or the sanitized failure of the call.
 */
export async function requireCurrentOwner(organizations: CurrentMembershipReader): Promise<void> {
  let organization: Awaited<ReturnType<OrganizationServiceClient['getOrganization']>>;
  try {
    organization = await organizations.getOrganization();
  } catch (error: unknown) {
    if (
      error instanceof ProblemException &&
      error.problem.status === 404 &&
      error.problem.code === 'organization.not-found'
    ) {
      throw new ProblemException({ status: 404, code: 'organization.not-found' });
    }
    throw sanitizedFailure(error);
  }
  const current = getOrganizationContext()?.organizationId;
  if (organization.id.toLowerCase() !== current?.toLowerCase()) {
    throw new ProblemException({ status: 503, code: 'upstream.failed' });
  }
  if (organization.role !== 'owner') {
    throw new ProblemException({ status: 403, code: 'organization.role-forbidden' });
  }
}

/**
 * Removes upstream details from a dependency failure: a declared `503` code is kept without its
 * details, an internal authorization failure is `503 upstream.unauthorized`, anything else
 * `503 upstream.failed`. A `503 upstream.unavailable` is raised by the gateway itself (an
 * internal route not served yet, an unavailable service) and kept as it is, so the public route
 * can answer the retry delay it may carry.
 */
export function sanitizedFailure(error: unknown): ProblemException {
  if (error instanceof ProblemException) {
    const { status, code } = error.problem;
    if (status === 503 && code === 'upstream.unavailable') {
      return error;
    }
    if (status === 503) {
      return new ProblemException({
        status: 503,
        code: ALLOWED_UNAVAILABLE.has(code) ? code : 'upstream.failed',
      });
    }
    if (status === 401 || status === 403) {
      return new ProblemException({ status: 503, code: 'upstream.unauthorized' });
    }
  }
  return new ProblemException({ status: 503, code: 'upstream.failed' });
}

/**
 * Keeps a Billing client error (`400`, `409`, `412`, `422`) as Billing answered it, details
 * included, for the public route to relay only the codes its operation declares; any other
 * failure is sanitized. Billing declares no `404`: the organization comes from the token, and the
 * owner check already answered for a missing membership.
 */
export function billingFailure(error: unknown): ProblemException {
  if (error instanceof ProblemException) {
    if ([400, 409, 412, 422].includes(error.problem.status)) {
      return error;
    }
  }
  return sanitizedFailure(error);
}
