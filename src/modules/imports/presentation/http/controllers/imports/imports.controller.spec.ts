import { ProblemException } from '@cadenway/nest-common';
import type request from 'supertest';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from 'vitest';

import { StorageServiceClient } from '../../../../../../clients/storage-service.client.js';
import { routeNotServed } from '../../../../../../problems/upstream-answer.js';
import {
  ATELIER_NORD_ID,
  CAMILLE_ORGANIZATION_SESSION,
  CAMILLE_ORGANIZATION_TOKEN,
  createFakeIdentity,
  type FakeIdentity,
} from '../../../../../../../tests/support/fake-identity.js';
import {
  IMPORT_ID,
  IMPORT_REPORT_CSV,
  IMPORT_UPLOAD_ID,
  importUploadReservation,
  taskProblem,
  type TaskServiceMethod,
} from '../../../../../../../tests/support/fake-task.js';
import {
  declaredProblemCodes,
  type SpecMethod,
} from '../../../../../../../tests/support/public-contract.js';
import {
  createRouteApplication,
  type RouteApplication,
} from '../../../../../../../tests/support/route-application.js';
import {
  expectEveryDeclaredStatus,
  runRouteCase,
  type CaseFakes,
  type RouteCase,
} from '../../../../../../../tests/support/route-cases.js';

/** The signed transfer of the contract example of `POST /v1/import-uploads`. */
const SIGNED_UPLOAD = {
  uploadId: IMPORT_UPLOAD_ID,
  method: 'POST' as const,
  url: 'https://files.example.com/fixtures/import-upload',
  fields: { ticket: 'fixture-ticket' },
  expiresAt: '2026-11-08T10:15:00Z',
};

/** A key the gateway derives for a reservation sent without one. */
const DERIVED_KEY = /^cw-gateway-upload\.v1\.[A-Za-z0-9_-]{43}$/u;

/** A client key that looks like a derived one: it is still forwarded as the client sent it. */
const DERIVED_KEY_PREFIX_SAMPLE = 'cw-gateway-upload.v1.chosen-by-the-client';

/** The declaration of the contract example of `POST /v1/import-uploads`. */
const DECLARATION = {
  source: 'trello',
  fileName: 'produit.json',
  contentType: 'application/json',
  sizeBytes: 2457600,
};

/** The creation of the contract example of `POST /v1/imports`. */
const CREATION = {
  uploadId: IMPORT_UPLOAD_ID,
  spaceId: '019a7000-1a2b-7c3d-8e4f-5a6b7c8d9e05',
  timeZone: 'Europe/Paris',
};

/** The column mapping of the contract example. */
const COLUMNS = {
  columnMapping: [
    { index: 0, field: 'name' },
    { index: 1, field: 'status' },
  ],
};

/** The status and member mapping of the contract example. */
const MAPPING = {
  statusMapping: [{ value: 'À faire', status: 'todo' }],
  memberMapping: [{ value: 'camillemartin', userId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30' }],
};

/** Codes the guards answer before any call: never relayed from task-service. */
const GUARD_CODES: ReadonlySet<string> = new Set([
  'auth.api-token-not-accepted',
  'auth.csrf-rejected',
  'auth.session-required',
  'auth.session-expired',
  'organization.not-selected',
  'organization.mfa-required',
  'organization.context-changed',
]);

/** One public import route as the cases exercise it. */
interface ImportRoute {
  // #region Properties
  /** Method of the public operation. */
  readonly method: SpecMethod;

  /** Path of the public operation, as the spec writes it. */
  readonly path: string;

  /** URL of a valid request. */
  readonly url: string;

  /** Call of the task-service client the route makes. */
  readonly call: TaskServiceMethod;

  /** Success status of the operation. */
  readonly status: number;

  /** Body of a valid request. */
  readonly body?: unknown;

  /** Headers of a valid request. */
  readonly headers?: Readonly<Record<string, string>>;

  /** Arguments the call receives for the valid request. */
  readonly calledWith: readonly unknown[];

  /** A request the public validator refuses with `400 request.invalid`. */
  readonly invalid: {
    readonly url?: string;
    readonly body?: unknown;
    readonly headers?: Readonly<Record<string, string>>;
  };

  /** Further checks of the success answer. */
  readonly check?: (response: request.Response, fakes: CaseFakes) => void;

  /** Declared public codes task-service does not declare for this operation: `503` instead. */
  readonly notRelayed?: readonly string[];
  // #endregion
}

/** The eight routes of `openapi/public/imports.yaml`. */
const ROUTES: readonly ImportRoute[] = [
  {
    method: 'post',
    path: '/v1/import-uploads',
    url: '/v1/import-uploads',
    call: 'reserveImportUpload',
    status: 201,
    body: DECLARATION,
    headers: { 'Idempotency-Key': 'upload-key' },
    calledWith: [DECLARATION, 'upload-key'],
    invalid: { body: { ...DECLARATION, sizeBytes: 20_971_521 } },
    check: (response) => {
      expect(response.body).toEqual(SIGNED_UPLOAD);
      expect(response.headers.location).toBe(`/v1/import-uploads/${IMPORT_UPLOAD_ID}`);
      expect(response.headers['cache-control']).toBe('no-store');
    },
  },
  {
    method: 'post',
    path: '/v1/imports',
    url: '/v1/imports',
    call: 'createImport',
    status: 201,
    body: CREATION,
    headers: { 'Idempotency-Key': 'import-key' },
    calledWith: [CREATION, 'import-key'],
    invalid: { body: { ...CREATION, dateOrder: 'year-first' } },
    check: (response) => {
      expect(response.headers.location).toBe(`/v1/imports/${IMPORT_ID}`);
      expect(response.headers.etag).toBe('"1"');
      expect(response.headers['cache-control']).toBe('private, no-store');
    },
  },
  {
    method: 'get',
    path: '/v1/imports',
    url: '/v1/imports?cursor=next&limit=20',
    call: 'listImports',
    status: 200,
    calledWith: [{ cursor: 'next', limit: 20 }],
    invalid: { url: '/v1/imports?status=ready' },
    check: (response) => {
      expect(response.headers['cache-control']).toBe('private, no-store');
    },
  },
  {
    method: 'get',
    path: '/v1/imports/{importId}',
    url: `/v1/imports/${IMPORT_ID}`,
    call: 'getImport',
    status: 200,
    calledWith: [IMPORT_ID],
    invalid: { url: '/v1/imports/not-an-id' },
    check: (response) => {
      expect(response.headers.etag).toBe('"1"');
      expect(response.headers['cache-control']).toBe('private, no-store');
    },
  },
  {
    method: 'post',
    path: '/v1/imports/{importId}/columns',
    url: `/v1/imports/${IMPORT_ID}/columns`,
    call: 'remapImportColumns',
    status: 202,
    body: COLUMNS,
    headers: { 'If-Match': '"3"' },
    calledWith: [IMPORT_ID, COLUMNS, '"3"'],
    invalid: { headers: { 'If-Match': 'W/"3"' } },
    notRelayed: ['organization.role-forbidden'],
    check: (response) => {
      expect(response.headers.etag).toBe('"1"');
    },
  },
  {
    method: 'post',
    path: '/v1/imports/{importId}/start',
    url: `/v1/imports/${IMPORT_ID}/start`,
    call: 'startImport',
    status: 202,
    body: MAPPING,
    headers: { 'If-Match': '"3"' },
    calledWith: [IMPORT_ID, MAPPING, '"3"'],
    invalid: { body: { statusMapping: [{ value: 'À faire', status: 'unknown' }] } },
    check: (response) => {
      expect(response.headers.etag).toBe('"1"');
    },
  },
  {
    method: 'post',
    path: '/v1/imports/{importId}/cancel',
    url: `/v1/imports/${IMPORT_ID}/cancel`,
    call: 'cancelImport',
    status: 200,
    body: {},
    calledWith: [IMPORT_ID, undefined],
    invalid: { body: { reason: 'later' } },
    notRelayed: ['organization.role-forbidden'],
    check: (response) => {
      expect(response.headers.etag).toBe('"1"');
    },
  },
  {
    method: 'get',
    path: '/v1/imports/{importId}/report',
    url: `/v1/imports/${IMPORT_ID}/report`,
    call: 'openImportReport',
    status: 200,
    calledWith: [IMPORT_ID, expect.any(AbortSignal)],
    invalid: { url: `/v1/imports/${IMPORT_ID.slice(1)}/report` },
    check: (response) => {
      expect(response.headers['content-type']).toBe('text/csv; charset=utf-8');
      expect(response.headers['content-disposition']).toBe(
        `attachment; filename="import-${IMPORT_ID}.csv"`,
      );
      expect(response.headers['cache-control']).toBe('private, no-store');
      const bom = String.fromCharCode(0xfeff);
      expect(bom + response.text.replace(bom, '')).toBe(IMPORT_REPORT_CSV);
    },
  },
];

/**
 * Builds the cases of one session-only import route: its success, every guard refusal before any
 * call (API token, no credential, no current organization, another site, a changed organization,
 * the rate limit), the validation of the request, every declared client error of task-service
 * relayed, an undeclared one and an unavailable task-service answered `503`.
 */
function importRouteCases(route: ImportRoute): readonly RouteCase[] {
  const label = `${route.method.toUpperCase()} ${route.path}`;
  const base = {
    method: route.method,
    path: route.path,
    url: route.url,
    ...(route.body === undefined ? {} : { body: route.body }),
    ...(route.headers === undefined ? {} : { headers: route.headers }),
  };
  const notCalled = (_response: request.Response, { task }: CaseFakes): void => {
    expect(task[route.call]).not.toHaveBeenCalled();
  };
  const cases: RouteCase[] = [
    {
      ...base,
      name: `${label} answers ${String(route.status)} for a session`,
      status: route.status,
      check: (response, fakes) => {
        expect(fakes.task[route.call]).toHaveBeenCalledExactlyOnceWith(...route.calledWith);
        route.check?.(response, fakes);
      },
    },
    {
      ...base,
      name: `${label} refuses a personal API token before any call`,
      credential: 'tasks-token',
      origin: null,
      status: 403,
      code: 'auth.api-token-not-accepted',
      check: notCalled,
    },
    {
      ...base,
      name: `${label} refuses a session without a current organization`,
      credential: 'session-without-organization',
      status: 403,
      code: 'organization.not-selected',
      check: notCalled,
    },
    {
      ...base,
      name: `${label} requires a session`,
      credential: 'none',
      status: 401,
      code: 'auth.session-required',
      check: notCalled,
    },
    {
      ...base,
      name: `${label} refuses a request outside its contract before any call`,
      ...(route.invalid.url === undefined ? {} : { url: route.invalid.url }),
      ...(route.invalid.body === undefined ? {} : { body: route.invalid.body }),
      headers: { ...route.headers, ...route.invalid.headers },
      status: 400,
      code: 'request.invalid',
      check: notCalled,
    },
    {
      ...base,
      name: `${label} answers 429 beyond the quota of the session`,
      arrange: ({ counter }) =>
        counter.consume.mockResolvedValue({ allowed: false, retryAfterSeconds: 9 }),
      status: 429,
      code: 'rate-limit.exceeded',
      check: (response, fakes) => {
        expect(response.headers['retry-after']).toBe('9');
        notCalled(response, fakes);
      },
    },
    {
      ...base,
      name: `${label} rejects a changed organization before any call`,
      headers: { ...route.headers, 'If-Organization-Match': ATELIER_NORD_ID },
      arrange: ({ identity }) => {
        identity.introspect.mockResolvedValueOnce({
          ...CAMILLE_ORGANIZATION_SESSION,
          organizationId: '019a7000-1a2b-7c3d-8e4f-5a6b7c8d9e01',
        });
      },
      status: 412,
      code: 'organization.context-changed',
      check: (response, fakes) => {
        expect(response.headers['cache-control']).toBe('private, no-store');
        expect(response.body).not.toHaveProperty('details');
        notCalled(response, fakes);
      },
    },
    {
      ...base,
      name: `${label} answers a client error its operation does not declare as 503 upstream.failed`,
      arrange: ({ task }) =>
        task[route.call].mockRejectedValue(taskProblem(422, 'import.undeclared-rule')),
      status: 503,
      code: 'upstream.failed',
      check: (response) => {
        expect((response.body as { details?: unknown }).details).toEqual({
          service: 'task-service',
        });
      },
    },
    {
      ...base,
      name: `${label} answers 503 upstream.unavailable while task-service does not serve it`,
      arrange: ({ task }) =>
        task[route.call].mockRejectedValue(routeNotServed('task-service', route.call, 10, null)),
      status: 503,
      code: 'upstream.unavailable',
      check: (response) => {
        expect(response.headers['retry-after']).toBe('10');
      },
    },
  ];
  if (route.method === 'post') {
    cases.push(
      {
        ...base,
        name: `${label} refuses a session request from another site before any call`,
        origin: 'https://evil.test',
        status: 403,
        code: 'auth.csrf-rejected',
        check: notCalled,
      },
      {
        method: route.method,
        path: route.path,
        url: route.url,
        name: `${label} refuses a zero-byte body before any call`,
        headers: { ...route.headers, 'Content-Type': 'application/json', 'Content-Length': '0' },
        status: 400,
        code: 'request.invalid',
        check: notCalled,
      },
    );
  }
  for (const status of [400, 403, 404, 409, 412, 422] as const) {
    for (const code of declaredProblemCodes(route.method, route.path, status)) {
      if (GUARD_CODES.has(code)) continue;
      if (route.notRelayed?.includes(code) === true) {
        cases.push({
          ...base,
          name: `${label} answers ${String(status)} ${code}, which task-service does not declare there, as 503`,
          arrange: ({ task }) => task[route.call].mockRejectedValue(taskProblem(status, code)),
          status: 503,
          code: 'upstream.failed',
        });
        continue;
      }
      cases.push({
        ...base,
        name: `${label} relays ${String(status)} ${code}`,
        arrange: ({ task }) =>
          task[route.call].mockRejectedValue(taskProblem(status, code, { status: 'failed' })),
        status,
        code,
        check: (response) => {
          const body = response.body as { detail?: unknown; details?: Record<string, unknown> };
          expect(body.detail).not.toBe('Internal wording that never reaches the browser.');
          expect(body.details).toEqual({ status: 'failed' });
        },
      });
    }
  }
  return cases;
}

/** Cases expanded from the contract. */
const CASES: readonly RouteCase[] = ROUTES.flatMap(importRouteCases);

describe('import routes', () => {
  let identity: FakeIdentity;
  let application: RouteApplication;
  let sign: Mock<StorageServiceClient['signImportSourceTransfer']>;

  beforeAll(async () => {
    identity = createFakeIdentity();
    application = await createRouteApplication(identity);
    sign = vi.fn();
    Object.assign(application.app.get(StorageServiceClient), { signImportSourceTransfer: sign });
  });

  // `mockReset` restores the implementation each fake was created with: the contract examples.
  beforeEach(() => {
    vi.resetAllMocks();
    sign.mockResolvedValue(SIGNED_UPLOAD);
  });

  afterAll(async () => {
    await application.app.close();
  });

  it('covers every declared status', () => {
    expectEveryDeclaredStatus(CASES);
  });

  it.each(CASES.map((routeCase) => [routeCase.name, routeCase] as const))(
    '%s',
    async (_name, routeCase) => {
      await runRouteCase(application, identity, routeCase);
    },
  );

  describe('POST /v1/import-uploads', () => {
    const upload = (arrange?: RouteCase['arrange']): Promise<request.Response> =>
      runRouteCase(application, identity, {
        name: 'upload',
        method: 'post',
        path: '/v1/import-uploads',
        url: '/v1/import-uploads',
        body: DECLARATION,
        status: 201,
        ...(arrange === undefined ? {} : { arrange }),
      });

    it('signs exactly the reservation task-service made, with its expiry', async () => {
      application.task.reserveImportUpload.mockResolvedValue({
        ...importUploadReservation(),
        fileName: 'produit.json',
      });
      sign.mockResolvedValue(SIGNED_UPLOAD);
      await upload();
      expect(sign).toHaveBeenCalledExactlyOnceWith(IMPORT_UPLOAD_ID, {
        expiresAt: '2026-11-08T10:15:00Z',
        fileName: 'produit.json',
        contentType: 'application/json',
        sizeBytes: 2457600,
      });
      expect(application.task.reserveImportUpload).toHaveBeenCalledExactlyOnceWith(
        DECLARATION,
        expect.stringMatching(DERIVED_KEY),
      );
    });

    describe('without an Idempotency-Key', () => {
      /** The key each reservation of the test carried, in order. */
      const reservationKeys = (): unknown[] =>
        application.task.reserveImportUpload.mock.calls.map((call) => call[1]);

      afterEach(() => {
        vi.useRealTimers();
      });

      it('reserves the same declaration again with the same derived key within the window', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-11-08T10:10:00Z'));
        await upload();
        vi.setSystemTime(new Date('2026-11-08T10:19:59Z'));
        await upload();

        const [first, second] = reservationKeys();
        expect(first).toMatch(DERIVED_KEY);
        expect(second).toBe(first);
        expect(sign).toHaveBeenCalledTimes(2);
      });

      it('reserves anew for another file or in a later window', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-11-08T10:10:00Z'));
        await upload();
        await runRouteCase(application, identity, {
          name: 'other file',
          method: 'post',
          path: '/v1/import-uploads',
          url: '/v1/import-uploads',
          body: { ...DECLARATION, fileName: 'autre.json' },
          status: 201,
        });
        vi.setSystemTime(new Date('2026-11-08T10:20:00Z'));
        await upload();

        const keys = reservationKeys();
        expect(keys).toHaveLength(3);
        for (const key of keys) expect(key).toMatch(DERIVED_KEY);
        expect(new Set(keys).size).toBe(3);
      });

      it('forwards a client key unchanged', async () => {
        await runRouteCase(application, identity, {
          name: 'client key',
          method: 'post',
          path: '/v1/import-uploads',
          url: '/v1/import-uploads',
          body: DECLARATION,
          headers: { 'Idempotency-Key': DERIVED_KEY_PREFIX_SAMPLE },
          status: 201,
        });

        expect(reservationKeys()).toEqual([DERIVED_KEY_PREFIX_SAMPLE]);
      });
    });

    it('never asks Storage to sign a refused reservation', async () => {
      application.task.reserveImportUpload.mockRejectedValue(
        taskProblem(409, 'import.upload-limit-reached'),
      );
      const response = await runRouteCase(application, identity, {
        name: 'limit',
        method: 'post',
        path: '/v1/import-uploads',
        url: '/v1/import-uploads',
        body: DECLARATION,
        status: 409,
        code: 'import.upload-limit-reached',
      });
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(sign).not.toHaveBeenCalled();
    });

    it.each([
      [422, 'import-source.file-too-large', 422, 'import.file-too-large'],
      [422, 'import-source.unsupported-type', 422, 'import.file-type-unsupported'],
      [422, 'idempotency.key-reused', 422, 'idempotency.key-reused'],
      [409, 'idempotency.request-in-progress', 409, 'idempotency.request-in-progress'],
      [409, 'import-source.upload-expired', 503, 'upstream.failed'],
      [400, 'request.invalid', 503, 'upstream.failed'],
      [403, 'auth.actor-not-allowed', 503, 'upstream.unauthorized'],
    ] as const)(
      'answers a Storage %i %s as %i %s',
      async (status, code, publicStatus, publicCode) => {
        sign.mockRejectedValue(
          new ProblemException({ status, code, details: { service: 'storage-service' } }),
        );
        await runRouteCase(application, identity, {
          name: code,
          method: 'post',
          path: '/v1/import-uploads',
          url: '/v1/import-uploads',
          body: DECLARATION,
          status: publicStatus,
          code: publicCode,
        });
      },
    );

    it('relays 503 storage.unavailable of Storage', async () => {
      sign.mockRejectedValue(
        new ProblemException({
          status: 503,
          code: 'storage.unavailable',
          details: { service: 'storage-service' },
        }),
      );
      await runRouteCase(application, identity, {
        name: 'storage down',
        method: 'post',
        path: '/v1/import-uploads',
        url: '/v1/import-uploads',
        body: DECLARATION,
        status: 503,
        code: 'storage.unavailable',
      });
    });
  });

  describe('POST /v1/imports', () => {
    it('titles access.role-insufficient as the import contract does', async () => {
      application.task.createImport.mockRejectedValue(
        taskProblem(403, 'access.role-insufficient', { role: 'view', requiredRole: 'edit' }),
      );
      const response = await runRouteCase(application, identity, {
        name: 'role',
        method: 'post',
        path: '/v1/imports',
        url: '/v1/imports',
        body: CREATION,
        status: 403,
        code: 'access.role-insufficient',
      });
      expect(response.body).toMatchObject({ title: 'Vous n’avez pas les droits nécessaires.' });
    });

    it('relays import.already-active with the active import', async () => {
      application.task.createImport.mockRejectedValue(
        taskProblem(409, 'import.already-active', { importId: IMPORT_ID }),
      );
      const response = await runRouteCase(application, identity, {
        name: 'active',
        method: 'post',
        path: '/v1/imports',
        url: '/v1/imports',
        body: CREATION,
        status: 409,
        code: 'import.already-active',
      });
      expect(response.body).toMatchObject({
        title: 'Un import est déjà en cours.',
        details: { importId: IMPORT_ID },
      });
    });
  });

  describe('session-only member activity', () => {
    it('marks a session request as member activity', async () => {
      await runRouteCase(application, identity, {
        name: 'activity',
        method: 'get',
        path: '/v1/imports/{importId}',
        url: `/v1/imports/${IMPORT_ID}`,
        status: 200,
      });
      expect(identity.introspect).toHaveBeenCalledWith(CAMILLE_ORGANIZATION_TOKEN, true);
    });
  });

  describe('GET /v1/imports/{importId}/report', () => {
    it('answers a body that fails before its first byte as its problem', async () => {
      application.task.openImportReport.mockResolvedValue({
        contentDisposition: `attachment; filename="import-${IMPORT_ID}.csv"`,
        content: {
          [Symbol.asyncIterator]: (): AsyncIterator<Uint8Array> => ({
            next: () =>
              Promise.reject(
                new ProblemException({
                  status: 503,
                  code: 'upstream.failed',
                  details: { service: 'task-service' },
                }),
              ),
          }),
        },
      });
      await runRouteCase(application, identity, {
        name: 'broken',
        method: 'get',
        path: '/v1/imports/{importId}/report',
        url: `/v1/imports/${IMPORT_ID}/report`,
        status: 503,
        code: 'upstream.failed',
      });
    });
  });
});
