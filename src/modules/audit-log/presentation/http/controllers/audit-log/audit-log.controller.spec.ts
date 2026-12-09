import { remainingBudgetMs } from '@cadenway/nest-common';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  createFakeIdentity,
  identityProblem,
  identityUnavailable,
  type FakeIdentity,
} from '../../../../../../../tests/support/fake-identity.js';
import { ATELIER_NORD_AUDIT_PAGE } from '../../../../../../../tests/support/fake-organization.js';
import {
  createRouteApplication,
  type RouteApplication,
} from '../../../../../../../tests/support/route-application.js';
import {
  expectEveryDeclaredStatus,
  runRouteCase,
  type RouteCase,
} from '../../../../../../../tests/support/route-cases.js';
import { outsideContract, routeNotServed } from '../../../../../../problems/upstream-answer.js';

const PATH = '/v1/organization/audit-log';
const EXPORT_PATH = '/v1/organization/audit-log/export';
const STALE_ORGANIZATION_ID = '019a5f3c-9e1f-7b2a-8c3d-4e5f6a7b8c31';
const CSV =
  '"Date";"Auteur";"Action";"Cible";"Adresse IP"\n' +
  '"2026-11-07T18:03:00Z";"Camille Martin";"a changé le rôle de Inès Robert";"Membre → Administratrice";"192.0.2.14"\n';

/** A problem of organization-service, as its internal HTTP client throws it. */
function organizationProblem(
  status: Parameters<typeof identityProblem>[0],
  code: string,
  details: Readonly<Record<string, unknown>> = {},
): ReturnType<typeof identityProblem> {
  return identityProblem(status, code, details, 'organization-service');
}

/** The CSV bytes, in two chunks. */
async function* csvChunks(): AsyncGenerator<Uint8Array> {
  const bytes = Buffer.from(CSV, 'utf8');
  yield await Promise.resolve(bytes.subarray(0, 20));
  yield bytes.subarray(20);
}

const LIST_CASES: readonly RouteCase[] = [
  {
    name: 'GET relays the filters and the cursor and answers the page privately',
    method: 'get',
    path: PATH,
    url: `${PATH}?limit=20&cursor=opaque&category=members,invitations&actorId=organization-service&occurredFrom=2026-11-01T00:00:00Z`,
    arrange: ({ organization }) =>
      organization.listAuditLog.mockResolvedValue(ATELIER_NORD_AUDIT_PAGE),
    status: 200,
    check: (response, { organization }) => {
      expect(response.body).toEqual(ATELIER_NORD_AUDIT_PAGE);
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(organization.listAuditLog).toHaveBeenCalledWith({
        category: ['members', 'invitations'],
        actorId: 'organization-service',
        occurredFrom: '2026-11-01T00:00:00Z',
        cursor: 'opaque',
        limit: 20,
      });
    },
  },
  {
    name: 'GET accepts repeated categories as the comma-separated list',
    method: 'get',
    path: PATH,
    url: `${PATH}?category=members&category=billing`,
    arrange: ({ organization }) =>
      organization.listAuditLog.mockResolvedValue(ATELIER_NORD_AUDIT_PAGE),
    status: 200,
    check: (_response, { organization }) => {
      expect(organization.listAuditLog).toHaveBeenCalledWith({
        category: ['members', 'billing'],
        limit: 50,
      });
    },
  },
  {
    name: 'GET refuses an unknown parameter before any call',
    method: 'get',
    path: PATH,
    url: `${PATH}?action=member.joined`,
    status: 400,
    code: 'request.invalid',
    check: (response, { organization }) => {
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(organization.listAuditLog).not.toHaveBeenCalled();
    },
  },
  {
    name: 'GET relays 400 request.invalid of a cursor sent with other filters',
    method: 'get',
    path: PATH,
    url: `${PATH}?cursor=opaque&category=members`,
    arrange: ({ organization }) =>
      organization.listAuditLog.mockRejectedValue(organizationProblem(400, 'request.invalid')),
    status: 400,
    code: 'request.invalid',
  },
  {
    name: 'GET answers 401 without a credential',
    method: 'get',
    path: PATH,
    url: PATH,
    credential: 'none',
    status: 401,
    code: 'auth.session-required',
  },
  {
    name: 'GET refuses a personal API token before any call',
    method: 'get',
    path: PATH,
    url: PATH,
    credential: 'members-token',
    status: 403,
    code: 'auth.api-token-not-accepted',
  },
  {
    name: 'GET answers 403 organization.not-selected without a current organization',
    method: 'get',
    path: PATH,
    url: PATH,
    credential: 'session-without-organization',
    status: 403,
    code: 'organization.not-selected',
  },
  {
    name: 'GET relays 403 organization.role-forbidden to a member',
    method: 'get',
    path: PATH,
    url: PATH,
    arrange: ({ organization }) =>
      organization.listAuditLog.mockRejectedValue(
        organizationProblem(403, 'organization.role-forbidden'),
      ),
    status: 403,
    code: 'organization.role-forbidden',
    check: (response) => {
      expect(response.body).toMatchObject({ title: 'Votre rôle ne permet pas cette action.' });
      expect(response.headers['cache-control']).toBe('private, no-store');
    },
  },
  {
    name: 'GET relays 404 organization.not-found',
    method: 'get',
    path: PATH,
    url: PATH,
    arrange: ({ organization }) =>
      organization.listAuditLog.mockRejectedValue(
        organizationProblem(404, 'organization.not-found'),
      ),
    status: 404,
    code: 'organization.not-found',
  },
  {
    name: 'GET refuses a stale expected organization before any call',
    method: 'get',
    path: PATH,
    url: PATH,
    headers: { 'If-Organization-Match': STALE_ORGANIZATION_ID },
    status: 412,
    code: 'organization.context-changed',
    check: (_response, { organization }) => {
      expect(organization.listAuditLog).not.toHaveBeenCalled();
    },
  },
  {
    name: 'GET answers 429 beyond the quota of the session',
    method: 'get',
    path: PATH,
    url: PATH,
    arrange: ({ counter }) =>
      counter.consume.mockResolvedValue({ allowed: false, retryAfterSeconds: 5 }),
    status: 429,
    code: 'rate-limit.exceeded',
  },
  {
    name: 'GET answers 503 upstream.unavailable with Retry-After while organization-service does not serve the route',
    method: 'get',
    path: PATH,
    url: PATH,
    arrange: ({ organization }) =>
      organization.listAuditLog.mockRejectedValue(
        routeNotServed('organization-service', 'listAuditLogInternal', 10, undefined),
      ),
    status: 503,
    code: 'upstream.unavailable',
    check: (response) => {
      expect(response.body).toMatchObject({ details: { service: 'organization-service' } });
      expect(response.headers['retry-after']).toBe('10');
    },
  },
];

const EXPORT_CASES: readonly RouteCase[] = [
  {
    name: 'GET export streams the CSV with the filename of organization-service',
    method: 'get',
    path: EXPORT_PATH,
    url: `${EXPORT_PATH}?category=members&occurredTo=2026-11-09T00:00:00Z`,
    arrange: ({ organization }) =>
      organization.openAuditLogExport.mockResolvedValue({
        filename: 'atelier-nord-audit-log-2026-11-08.csv',
        content: csvChunks(),
      }),
    status: 200,
    check: (response, { organization }) => {
      expect(response.text).toBe(CSV);
      expect(response.headers['content-type']).toBe('text/csv; charset=utf-8');
      expect(response.headers['content-disposition']).toBe(
        'attachment; filename="atelier-nord-audit-log-2026-11-08.csv"',
      );
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(organization.openAuditLogExport).toHaveBeenCalledWith(
        { category: ['members'], occurredTo: '2026-11-09T00:00:00Z' },
        expect.any(AbortSignal),
      );
      expect(organization.openAuditLogExport.mock.calls[0]?.[0]).not.toHaveProperty('language');
    },
  },
  {
    name: 'GET export relays the language of the request unchanged',
    method: 'get',
    path: EXPORT_PATH,
    url: `${EXPORT_PATH}?category=members&language=fr-FR`,
    arrange: ({ organization }) =>
      organization.openAuditLogExport.mockResolvedValue({
        filename: 'atelier-nord-audit-log-2026-11-08.csv',
        content: csvChunks(),
      }),
    status: 200,
    check: (response, { organization }) => {
      expect(response.text).toBe(CSV);
      expect(organization.openAuditLogExport).toHaveBeenCalledWith(
        { category: ['members'], language: 'fr-FR' },
        expect.any(AbortSignal),
      );
    },
  },
  {
    name: 'GET export refuses a repeated language before any call',
    method: 'get',
    path: EXPORT_PATH,
    url: `${EXPORT_PATH}?language=en&language=fr`,
    status: 400,
    code: 'request.invalid',
    check: (_response, { organization }) => {
      expect(organization.openAuditLogExport).not.toHaveBeenCalled();
    },
  },
  {
    name: 'GET export refuses the page parameters of the list',
    method: 'get',
    path: EXPORT_PATH,
    url: `${EXPORT_PATH}?limit=10`,
    status: 400,
    code: 'request.invalid',
  },
  {
    name: 'GET export answers 401 without a credential',
    method: 'get',
    path: EXPORT_PATH,
    url: EXPORT_PATH,
    credential: 'none',
    status: 401,
    code: 'auth.session-required',
  },
  {
    name: 'GET export relays 403 organization.role-forbidden',
    method: 'get',
    path: EXPORT_PATH,
    url: EXPORT_PATH,
    arrange: ({ organization }) =>
      organization.openAuditLogExport.mockRejectedValue(
        organizationProblem(403, 'organization.role-forbidden'),
      ),
    status: 403,
    code: 'organization.role-forbidden',
  },
  {
    name: 'GET export relays 404 organization.not-found',
    method: 'get',
    path: EXPORT_PATH,
    url: EXPORT_PATH,
    arrange: ({ organization }) =>
      organization.openAuditLogExport.mockRejectedValue(
        organizationProblem(404, 'organization.not-found'),
      ),
    status: 404,
    code: 'organization.not-found',
  },
  {
    name: 'GET export refuses a stale expected organization',
    method: 'get',
    path: EXPORT_PATH,
    url: EXPORT_PATH,
    headers: { 'If-Organization-Match': STALE_ORGANIZATION_ID },
    status: 412,
    code: 'organization.context-changed',
  },
  {
    name: 'GET export relays the row limit with its French title and maxRows',
    method: 'get',
    path: EXPORT_PATH,
    url: EXPORT_PATH,
    arrange: ({ organization }) =>
      organization.openAuditLogExport.mockRejectedValue(
        organizationProblem(422, 'audit-log.export-row-limit-reached', { maxRows: 10000 }),
      ),
    status: 422,
    code: 'audit-log.export-row-limit-reached',
    check: (response) => {
      expect(response.body).toMatchObject({
        title: 'Le journal dépasse la limite d’export : réduisez la période.',
        details: { maxRows: 10000 },
      });
      expect(response.headers['content-disposition']).toBeUndefined();
    },
  },
  {
    name: 'GET export answers 429 beyond the quota of the session',
    method: 'get',
    path: EXPORT_PATH,
    url: EXPORT_PATH,
    arrange: ({ counter }) =>
      counter.consume.mockResolvedValue({ allowed: false, retryAfterSeconds: 5 }),
    status: 429,
    code: 'rate-limit.exceeded',
  },
  {
    name: 'GET export answers 503 upstream.failed as a problem when the stream fails before its first chunk',
    method: 'get',
    path: EXPORT_PATH,
    url: EXPORT_PATH,
    arrange: ({ organization }) =>
      organization.openAuditLogExport.mockResolvedValue({
        filename: 'atelier-nord-audit-log-2026-11-08.csv',
        content: {
          [Symbol.asyncIterator]: () => ({
            next: () =>
              Promise.reject(
                outsideContract('organization-service', 'exportAuditLogInternal', 'interrupted'),
              ),
          }),
        },
      }),
    status: 503,
    code: 'upstream.failed',
    check: (response) => {
      expect(response.headers['content-type']).toMatch(/^application\/problem\+json/u);
      expect(response.headers['content-disposition']).toBeUndefined();
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(response.body).toMatchObject({ details: { service: 'organization-service' } });
    },
  },
  {
    name: 'GET export answers 503 when organization-service cannot answer',
    method: 'get',
    path: EXPORT_PATH,
    url: EXPORT_PATH,
    arrange: ({ organization }) =>
      organization.openAuditLogExport.mockRejectedValue(
        identityUnavailable('timeout', 'organization-service'),
      ),
    status: 503,
    code: 'upstream.timeout',
  },
];

describe('routes of /v1/organization/audit-log', () => {
  let identity: FakeIdentity;
  let application: RouteApplication;

  beforeAll(async () => {
    identity = createFakeIdentity();
    application = await createRouteApplication(identity);
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  afterAll(async () => {
    await application.app.close();
  });

  it('exercises every status each route declares', () => {
    expectEveryDeclaredStatus([...LIST_CASES, ...EXPORT_CASES]);
  });

  it.each(
    [...LIST_CASES, ...EXPORT_CASES].map(
      (routeCase: RouteCase) => [routeCase.name, routeCase] as const,
    ),
  )('%s', async (_name, routeCase) => {
    await runRouteCase(application, identity, routeCase);
  });

  it('gives the export a request deadline of 120 seconds, and the list the shared 10', async () => {
    let exportBudget: number | undefined;
    let listBudget: number | undefined;
    application.organization.openAuditLogExport.mockImplementation(() => {
      exportBudget = remainingBudgetMs();
      return Promise.resolve({
        filename: 'atelier-nord-audit-log-2026-11-08.csv',
        content: csvChunks(),
      });
    });
    application.organization.listAuditLog.mockImplementation(() => {
      listBudget = remainingBudgetMs();
      return Promise.resolve(ATELIER_NORD_AUDIT_PAGE);
    });

    await runRouteCase(application, identity, {
      name: 'export deadline',
      method: 'get',
      path: EXPORT_PATH,
      url: EXPORT_PATH,
      headers: { 'X-Request-Timeout-Ms': '1000' },
      status: 200,
    });
    await runRouteCase(application, identity, {
      name: 'list deadline',
      method: 'get',
      path: PATH,
      url: PATH,
      status: 200,
    });

    expect(exportBudget).toBeGreaterThan(110_000);
    expect(exportBudget).toBeLessThanOrEqual(120_000);
    expect(listBudget).toBeGreaterThan(0);
    expect(listBudget).toBeLessThanOrEqual(10_000);
  });
});
