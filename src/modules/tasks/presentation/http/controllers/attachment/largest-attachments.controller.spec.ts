import { ProblemException, runWithOrganizationContext } from '@cadenway/nest-common';
import type { Response } from 'express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { StorageServiceClient } from '../../../../../../clients/storage-service.client.js';
import {
  ATELIER_NORD_ID,
  CAMILLE_ORGANIZATION_TOKEN,
  MEMBERS_TOKEN,
  createFakeIdentity,
} from '../../../../../../../tests/support/fake-identity.js';
import { ATELIER_NORD } from '../../../../../../../tests/support/fake-organization.js';
import { expectPublicResponse } from '../../../../../../../tests/support/public-contract.js';
import {
  createRouteApplication,
  type RouteApplication,
} from '../../../../../../../tests/support/route-application.js';
import type { ListLargestAttachments } from '../../../../application/use-cases/queries/attachment/list-largest-attachments/list-largest-attachments.use-case.js';
import { LargestAttachmentsController } from './largest-attachments.controller.js';

const PATH = '/v1/attachments/largest';
const SESSION = `__Host-cw_session=${CAMILLE_ORGANIZATION_TOKEN}`;

const READABLE = {
  id: '019a7004-3b2c-7d4e-8f5a-6b7c8d9e0f21',
  taskKey: 'CAD-482',
  fileName: 'Visite-chantier-Roubaix.mp4',
  contentType: 'video/mp4',
  sizeBytes: 25165824,
  authorUserId: '019a5f3c-9e1f-7b2a-8c3d-4e5f6a7b8c31',
  uploadedAt: '2026-10-21T14:12:00Z',
  version: 1,
};
const UNREADABLE = {
  id: '019a7004-3b2c-7d4e-8f5a-6b7c8d9e0f99',
  taskKey: 'RH-12',
  fileName: 'Contrat-confidentiel.pdf',
  contentType: 'application/pdf',
  sizeBytes: 23068672,
  authorUserId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30',
  uploadedAt: '2026-09-03T16:20:00Z',
  version: 2,
};

describe('GET /v1/attachments/largest', () => {
  let application: RouteApplication;
  const storage = {
    listLargestAttachments: vi.fn<StorageServiceClient['listLargestAttachments']>(),
  };

  beforeAll(async () => {
    application = await createRouteApplication(createFakeIdentity());
    Object.assign(application.app.get(StorageServiceClient), storage);
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  afterAll(async () => {
    await application.app.close();
  });

  /** Lets the caller be an owner, a storage page and the visible keys of task-service. */
  function arrange(
    page: Awaited<ReturnType<StorageServiceClient['listLargestAttachments']>>,
    visible: readonly string[],
    role: 'owner' | 'admin' | 'member' = 'owner',
  ): void {
    application.organization.getOrganization.mockResolvedValue({ ...ATELIER_NORD, role });
    storage.listLargestAttachments.mockResolvedValue(page);
    application.task.getTaskVisibility.mockResolvedValue(visible);
  }

  it('redacts the files of unreadable tasks to their size and date, in storage order, privately', async () => {
    arrange({ items: [READABLE, UNREADABLE], nextCursor: null }, ['CAD-482']);

    const response = await request(application.server)
      .get(`${PATH}?limit=2`)
      .set('Cookie', SESSION);

    expectPublicResponse('get', PATH, response);
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(response.body).toEqual({
      items: [
        { redacted: false, ...READABLE },
        { redacted: true, sizeBytes: UNREADABLE.sizeBytes, uploadedAt: UNREADABLE.uploadedAt },
      ],
      nextCursor: null,
    });
    for (const secret of [
      UNREADABLE.id,
      UNREADABLE.taskKey,
      UNREADABLE.fileName,
      UNREADABLE.contentType,
      UNREADABLE.authorUserId,
    ]) {
      expect(response.text).not.toContain(secret);
    }
    expect(storage.listLargestAttachments).toHaveBeenCalledWith({ limit: 2 });
    expect(application.task.getTaskVisibility).toHaveBeenCalledTimes(1);
    expect(application.task.getTaskVisibility.mock.calls[0]?.[0]).toEqual(['CAD-482', 'RH-12']);
  });

  it('lets an admin read the page and lists readable files in full', async () => {
    arrange({ items: [READABLE], nextCursor: null }, ['CAD-482'], 'admin');

    const response = await request(application.server).get(PATH).set('Cookie', SESSION);

    expectPublicResponse('get', PATH, response);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ items: [{ redacted: false, ...READABLE }], nextCursor: null });
    expect(storage.listLargestAttachments).toHaveBeenCalledWith({ limit: 50 });
  });

  it('answers an empty storage page without a visibility call and seals its cursor', async () => {
    arrange({ items: [], nextCursor: 'storage-cursor-after-redacted-id' }, []);

    const first = await request(application.server).get(PATH).set('Cookie', SESSION);

    expectPublicResponse('get', PATH, first);
    expect(first.status).toBe(200);
    const { items, nextCursor: sealed } = first.body as { items: unknown[]; nextCursor: string };
    expect(items).toEqual([]);
    expect(typeof sealed).toBe('string');
    expect(sealed).not.toContain('storage-cursor');
    expect(application.task.getTaskVisibility).not.toHaveBeenCalled();

    arrange({ items: [], nextCursor: null }, []);
    const second = await request(application.server)
      .get(PATH)
      .query({ cursor: sealed })
      .set('Cookie', SESSION);

    expect(second.status).toBe(200);
    expect(storage.listLargestAttachments).toHaveBeenLastCalledWith({
      cursor: 'storage-cursor-after-redacted-id',
      limit: 50,
    });
  });

  it('refuses a cursor the gateway did not seal with 400 request.invalid before any call', async () => {
    const response = await request(application.server)
      .get(PATH)
      .query({ cursor: 'storage-cursor-after-redacted-id' })
      .set('Cookie', SESSION);

    expectPublicResponse('get', PATH, response);
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      code: 'request.invalid',
      details: { issues: [{ in: 'query', path: 'cursor', code: 'invalid_cursor' }] },
    });
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(application.organization.getOrganization).not.toHaveBeenCalled();
    expect(storage.listLargestAttachments).not.toHaveBeenCalled();
  });

  it('answers 503 task.visibility-unavailable without any item when task-service cannot decide', async () => {
    arrange({ items: [READABLE, UNREADABLE], nextCursor: null }, []);
    application.task.getTaskVisibility.mockRejectedValue(
      new ProblemException({
        status: 503,
        code: 'upstream.unavailable',
        details: { service: 'task-service' },
      }),
    );

    const response = await request(application.server).get(PATH).set('Cookie', SESSION);

    expectPublicResponse('get', PATH, response);
    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({
      code: 'task.visibility-unavailable',
      details: { service: 'task-service' },
    });
    expect(response.text).not.toContain(READABLE.fileName);
    expect(response.text).not.toContain(UNREADABLE.fileName);
  });

  it('refuses a member with 403 organization.role-forbidden without reading storage', async () => {
    arrange({ items: [READABLE], nextCursor: null }, ['CAD-482'], 'member');

    const response = await request(application.server).get(PATH).set('Cookie', SESSION);

    expectPublicResponse('get', PATH, response);
    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({
      code: 'organization.role-forbidden',
      title: 'Votre rôle ne permet pas cette action.',
    });
    expect(storage.listLargestAttachments).not.toHaveBeenCalled();
  });

  it('refuses a personal API token with 403 auth.api-token-not-accepted', async () => {
    const response = await request(application.server)
      .get(PATH)
      .set('Authorization', `Bearer ${MEMBERS_TOKEN}`);

    expectPublicResponse('get', PATH, response);
    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: 'auth.api-token-not-accepted' });
    expect(application.organization.getOrganization).not.toHaveBeenCalled();
  });

  it('answers 412 organization.context-changed for another expected organization', async () => {
    const response = await request(application.server)
      .get(PATH)
      .set('Cookie', SESSION)
      .set('If-Organization-Match', '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30');

    expectPublicResponse('get', PATH, response);
    expect(response.status).toBe(412);
    expect(response.body).toMatchObject({ code: 'organization.context-changed' });
    expect(response.headers['cache-control']).toBe('private, no-store');
  });

  it('relays 404 organization.not-found and 503 storage.unavailable', async () => {
    application.organization.getOrganization.mockRejectedValueOnce(
      new ProblemException({ status: 404, code: 'organization.not-found' }),
    );
    const missing = await request(application.server).get(PATH).set('Cookie', SESSION);
    expectPublicResponse('get', PATH, missing);
    expect(missing.status).toBe(404);

    arrange({ items: [], nextCursor: null }, []);
    storage.listLargestAttachments.mockRejectedValue(
      new ProblemException({
        status: 503,
        code: 'storage.unavailable',
        details: { service: 'storage-service' },
      }),
    );
    const unavailable = await request(application.server).get(PATH).set('Cookie', SESSION);
    expectPublicResponse('get', PATH, unavailable);
    expect(unavailable.status).toBe(503);
    expect(unavailable.body).toMatchObject({ code: 'storage.unavailable' });
  });
});

describe('LargestAttachmentsController', () => {
  it('fails a redacted item that would carry another member instead of disclosing it', async () => {
    const listing = {
      execute: vi.fn(() =>
        Promise.resolve({
          items: [
            {
              redacted: true as const,
              sizeBytes: 100,
              uploadedAt: '2026-11-20T10:00:00Z',
              fileName: 'leak.pdf',
            },
          ],
          nextCursor: null,
        }),
      ),
    } as unknown as ListLargestAttachments;
    const controller = new LargestAttachmentsController(listing);
    const response = { setHeader: vi.fn() } as unknown as Response;

    await expect(
      runWithOrganizationContext(
        {
          organizationId: ATELIER_NORD_ID,
          actor: { type: 'user', id: '019a700b-1a2b-7c3d-8e4f-5a6b7c8d9e02' },
          role: 'owner',
          scopes: [],
        },
        () => controller.list({ limit: 50 }, response),
      ),
    ).rejects.toMatchObject({ problem: { status: 503, code: 'upstream.failed' } });
  });
});
