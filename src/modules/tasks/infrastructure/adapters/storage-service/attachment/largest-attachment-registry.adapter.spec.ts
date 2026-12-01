import {
  ProblemException,
  runWithOrganizationContext,
  type OrganizationContext,
} from '@cadenway/nest-common';
import { describe, expect, it, vi } from 'vitest';

import type { OrganizationServiceClient } from '../../../../../../clients/organization-service.client.js';
import type { StorageServiceClient } from '../../../../../../clients/storage-service.client.js';
import type { TaskServiceClient } from '../../../../../../clients/task-service.client.js';
import { createLargestAttachmentRegistry } from './largest-attachment-registry.adapter.js';

const organizationId = '019a700b-1a2b-7c3d-8e4f-5a6b7c8d9e01';
const context: OrganizationContext = {
  organizationId,
  actor: { type: 'user', id: '019a700b-1a2b-7c3d-8e4f-5a6b7c8d9e02' },
  role: 'owner',
  scopes: [],
};
const RECORD = {
  id: '019a7004-3b2c-7d4e-8f5a-6b7c8d9e0f21',
  taskKey: 'CAD-482',
  fileName: 'capture.png',
  contentType: 'image/png',
  sizeBytes: 100,
  authorUserId: null,
  uploadedAt: '2026-11-20T10:00:00Z',
  version: 1,
};

function fixture(role: 'owner' | 'admin' | 'member' | 'guest' = 'owner', id = organizationId) {
  const getOrganization = vi.fn<OrganizationServiceClient['getOrganization']>().mockResolvedValue({
    id,
    name: 'Atelier Nord',
    slug: 'atelier-nord',
    description: null,
    website: null,
    defaultLanguage: 'fr',
    plan: 'free',
    memberCount: 1,
    role,
    createdAt: '2026-11-20T08:00:00Z',
    version: 1,
  });
  const listLargestAttachments = vi
    .fn<StorageServiceClient['listLargestAttachments']>()
    .mockResolvedValue({ items: [RECORD], nextCursor: null });
  const getTaskVisibility = vi
    .fn<TaskServiceClient['getTaskVisibility']>()
    .mockResolvedValue(['CAD-482']);
  const registry = createLargestAttachmentRegistry(
    { getOrganization },
    { listLargestAttachments },
    { getTaskVisibility },
  );
  return { registry, getOrganization, listLargestAttachments, getTaskVisibility };
}

describe('createLargestAttachmentRegistry', () => {
  it.each(['owner', 'admin'] as const)('lets a current %s read the largest files', async (role) => {
    const { registry } = fixture(role);

    await expect(runWithOrganizationContext(context, () => registry.authorize())).resolves.toBe(
      undefined,
    );
  });

  it.each(['member', 'guest'] as const)(
    'refuses a current %s with 403 organization.role-forbidden',
    async (role) => {
      const { registry } = fixture(role);

      await expect(
        runWithOrganizationContext(context, () => registry.authorize()),
      ).rejects.toMatchObject({ problem: { status: 403, code: 'organization.role-forbidden' } });
    },
  );

  it('answers a role of another organization as 503 upstream.failed', async () => {
    const { registry } = fixture('owner', '019a700b-1a2b-7c3d-8e4f-5a6b7c8d9eff');

    await expect(
      runWithOrganizationContext(context, () => registry.authorize()),
    ).rejects.toMatchObject({
      problem: {
        status: 503,
        code: 'upstream.failed',
        details: { service: 'organization-service' },
      },
    });
  });

  it('sends the cursor only when there is one', async () => {
    const { registry, listLargestAttachments } = fixture();

    await registry.list(undefined, 20);
    await registry.list('storage-cursor', 20);

    expect(listLargestAttachments.mock.calls).toEqual([
      [{ limit: 20 }],
      [{ cursor: 'storage-cursor', limit: 20 }],
    ]);
  });

  it('answers a storage refusal of the opened cursor as an invalid cursor', async () => {
    const { registry, listLargestAttachments } = fixture();
    listLargestAttachments.mockRejectedValue(
      new ProblemException({ status: 400, code: 'request.invalid' }),
    );

    await expect(registry.list('storage-cursor', 20)).rejects.toMatchObject({
      problem: {
        status: 400,
        code: 'request.invalid',
        details: { issues: [{ in: 'query', path: 'cursor', code: 'invalid_cursor' }] },
      },
    });
    await expect(registry.list(undefined, 20)).rejects.toMatchObject({
      problem: { status: 400, code: 'request.invalid' },
    });
  });

  it('answers a page larger than the limit as 503 upstream.failed', async () => {
    const { registry, listLargestAttachments } = fixture();
    listLargestAttachments.mockResolvedValue({ items: [RECORD, RECORD], nextCursor: null });

    await expect(registry.list(undefined, 1)).rejects.toMatchObject({
      problem: { status: 503, code: 'upstream.failed', details: { service: 'storage-service' } },
    });
  });

  it('decides the visible keys in one call', async () => {
    const { registry, getTaskVisibility } = fixture();

    await expect(registry.visibleTaskKeys(['CAD-482', 'RH-12'])).resolves.toEqual(
      new Set(['CAD-482']),
    );
    expect(getTaskVisibility).toHaveBeenCalledTimes(1);
    expect(getTaskVisibility).toHaveBeenCalledWith(['CAD-482', 'RH-12']);
  });

  it.each([
    new ProblemException({ status: 503, code: 'upstream.unavailable' }),
    new ProblemException({ status: 503, code: 'upstream.timeout' }),
    new ProblemException({ status: 503, code: 'upstream.failed' }),
    new ProblemException({ status: 403, code: 'auth.actor-not-allowed' }),
  ])(
    'answers a visibility failure ($problem.code) as 503 task.visibility-unavailable',
    async (failure) => {
      const { registry, getTaskVisibility } = fixture();
      getTaskVisibility.mockRejectedValue(failure);

      await expect(registry.visibleTaskKeys(['CAD-482'])).rejects.toMatchObject({
        problem: {
          status: 503,
          code: 'task.visibility-unavailable',
          details: { service: 'task-service' },
        },
      });
    },
  );
});
