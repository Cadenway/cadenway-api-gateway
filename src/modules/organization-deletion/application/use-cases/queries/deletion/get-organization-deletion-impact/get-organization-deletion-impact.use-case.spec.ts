import { ProblemException } from '@cadenway/nest-common';
import { describe, expect, it, vi } from 'vitest';

import type { OrganizationStorage } from '../../../../ports/outbound/billing/organization-storage/organization-storage.port.js';
import type { OrganizationDeletionRegistry } from '../../../../ports/outbound/organization-service/organization-deletions/organization-deletion-registry.port.js';
import type { OrganizationContent } from '../../../../ports/outbound/task-service/organization-content/organization-content.port.js';
import { GetOrganizationDeletionImpact } from './get-organization-deletion-impact.use-case.js';

/** A registry whose only used method counts the members. */
function registryCounting(
  countMembers: OrganizationDeletionRegistry['countMembers'],
): OrganizationDeletionRegistry {
  const unexpected = (): Promise<never> => Promise.reject(new Error('Unexpected call.'));
  return {
    countMembers: vi.fn(countMembers),
    scheduleDeletion: vi.fn(unexpected),
    listOwnedDeletions: vi.fn(unexpected),
    cancelDeletion: vi.fn(unexpected),
  };
}

/** A read that never answers, but rejects once its signal aborts. */
function hanging<TValue>(signal: AbortSignal): Promise<TValue> {
  return new Promise<TValue>((_resolve, reject) => {
    signal.addEventListener('abort', () => {
      reject(new Error('aborted'));
    });
  });
}

const PEOPLE = { members: 16, guests: 2 };

describe('GetOrganizationDeletionImpact', () => {
  it('composes the members, the content and the storage with nothing partial', async () => {
    const content: OrganizationContent = {
      countContent: vi.fn(() => Promise.resolve({ spaces: 6, tasks: 1284 })),
    };
    const storage: OrganizationStorage = {
      readAttachmentBytes: vi.fn(() => Promise.resolve(1_240_000_000)),
    };
    const impact = new GetOrganizationDeletionImpact(
      registryCounting(() => Promise.resolve(PEOPLE)),
      content,
      storage,
    );

    await expect(impact.execute()).resolves.toEqual({
      members: 16,
      guests: 2,
      spaces: 6,
      tasks: 1284,
      storageBytes: 1_240_000_000,
      partial: [],
    });
  });

  it('reads the secondary parts only after organization-service confirmed the owner', async () => {
    let releaseOwner = (): void => undefined;
    const owner = new Promise<typeof PEOPLE>((resolve) => {
      releaseOwner = () => {
        resolve(PEOPLE);
      };
    });
    const countContent = vi.fn(() => Promise.resolve({ spaces: 1, tasks: 2 }));
    const readAttachmentBytes = vi.fn(() => Promise.resolve(3));
    const pending = new GetOrganizationDeletionImpact(
      registryCounting(() => owner),
      { countContent },
      { readAttachmentBytes },
    ).execute();

    await Promise.resolve();
    expect(countContent).not.toHaveBeenCalled();
    expect(readAttachmentBytes).not.toHaveBeenCalled();
    releaseOwner();
    await expect(pending).resolves.toMatchObject({ partial: [] });
  });

  it('fails as organization-service answered, without calling the secondary services', async () => {
    const refusal = new ProblemException({ status: 403, code: 'organization.role-forbidden' });
    const countContent = vi.fn<OrganizationContent['countContent']>();
    const readAttachmentBytes = vi.fn<OrganizationStorage['readAttachmentBytes']>();
    const impact = new GetOrganizationDeletionImpact(
      registryCounting(() => Promise.reject(refusal)),
      { countContent },
      { readAttachmentBytes },
    );

    await expect(impact.execute()).rejects.toBe(refusal);
    expect(countContent).not.toHaveBeenCalled();
    expect(readAttachmentBytes).not.toHaveBeenCalled();
  });

  it('names content in partial when task-service fails, whatever its error', async () => {
    const impact = new GetOrganizationDeletionImpact(
      registryCounting(() => Promise.resolve(PEOPLE)),
      {
        countContent: () =>
          Promise.reject(
            new ProblemException({ status: 403, code: 'organization.role-forbidden' }),
          ),
      },
      { readAttachmentBytes: () => Promise.resolve(42) },
    );

    await expect(impact.execute()).resolves.toEqual({
      members: 16,
      guests: 2,
      spaces: null,
      tasks: null,
      storageBytes: 42,
      partial: ['content'],
    });
  });

  it('cancels and names a slow secondary part past its deadline', async () => {
    let storageSignal: AbortSignal | undefined;
    const impact = new GetOrganizationDeletionImpact(
      registryCounting(() => Promise.resolve(PEOPLE)),
      { countContent: (signal) => hanging(signal) },
      {
        readAttachmentBytes: (signal) => {
          storageSignal = signal;
          return new Promise<number>(() => undefined);
        },
      },
      20,
    );

    await expect(impact.execute()).resolves.toEqual({
      members: 16,
      guests: 2,
      spaces: null,
      tasks: null,
      storageBytes: null,
      partial: ['content', 'storage'],
    });
    expect(storageSignal?.aborted).toBe(true);
  });
});
