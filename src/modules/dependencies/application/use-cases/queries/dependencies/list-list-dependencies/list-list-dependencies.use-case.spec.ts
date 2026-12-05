import { describe, expect, it, vi } from 'vitest';
import type { DependenciesRegistry } from '../../../../ports/outbound/task-service/dependencies/dependencies-registry.port.js';
import { ListListDependencies } from './list-list-dependencies.use-case.js';

describe('ListListDependencies', () => {
  it('forwards the list and cursor and returns the dependency page', async () => {
    const result = {
      items: [
        {
          id: '019a7007-8b9c-7d0e-8f1a-2b3c4d5e6f01',
          blockerKey: 'CAD-482',
          blockedKey: 'CAD-483',
        },
      ],
      nextCursor: 'another-page',
    };
    const call = vi.fn().mockResolvedValue(result);
    const registry = { listListDependencies: call } as unknown as DependenciesRegistry;
    await expect(
      new ListListDependencies(registry).execute('019a7000-1a2b-7c3d-8e4f-5a6b7c8d9e02', {
        limit: 20,
        cursor: 'next-page',
      }),
    ).resolves.toEqual(result);
    expect(call).toHaveBeenCalledExactlyOnceWith('019a7000-1a2b-7c3d-8e4f-5a6b7c8d9e02', {
      limit: 20,
      cursor: 'next-page',
    });
  });
});
