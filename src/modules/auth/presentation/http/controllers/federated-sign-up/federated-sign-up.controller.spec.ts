import { describe, expect, it, vi } from 'vitest';
import type { Response } from 'express';

import { StartFederatedSignUp } from '../../../../application/use-cases/commands/federated-sign-in/start-federated-sign-up/start-federated-sign-up.use-case.js';
import { ListEnabledSignUpProviders } from '../../../../application/use-cases/queries/federated-sign-in/list-enabled-sign-up-providers/list-enabled-sign-up-providers.use-case.js';
import { FederatedSignUpController } from './federated-sign-up.controller.js';

describe('federated sign-up controller', () => {
  it('lists providers and sets a browser binding for a started sign-up', async () => {
    const authority = {
      listEnabledSignUpProviders: vi
        .fn()
        .mockResolvedValue({ providers: [{ provider: 'github' }] }),
      startFederatedSignUp: vi.fn().mockResolvedValue({
        authorizationUrl: 'https://github.com/login/oauth/authorize',
        browserBinding: 'A'.repeat(43),
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }),
    };
    const controller = new FederatedSignUpController(
      new ListEnabledSignUpProviders(authority),
      new StartFederatedSignUp(authority),
      { FEDERATED_CONTINUATION_URL: 'https://app.example.test/auth/federated/continue' },
    );
    const setHeader = vi.fn();
    const response = { setHeader } as unknown as Response;
    await expect(controller.list(response)).resolves.toEqual({
      providers: [{ provider: 'github' }],
    });
    const body = { provider: 'github', acceptTerms: true, rememberMe: false } as const;
    await expect(controller.start(body, response)).resolves.toEqual({
      authorizationUrl: 'https://github.com/login/oauth/authorize',
    });
    expect(authority.startFederatedSignUp).toHaveBeenCalledWith(body);
    expect(setHeader).toHaveBeenCalledWith(
      'Set-Cookie',
      expect.arrayContaining([expect.stringContaining('HttpOnly')]),
    );
  });

  it('refuses discovery and start when the continuation is not configured', async () => {
    const authority = { listEnabledSignUpProviders: vi.fn(), startFederatedSignUp: vi.fn() };
    const controller = new FederatedSignUpController(
      new ListEnabledSignUpProviders(authority),
      new StartFederatedSignUp(authority),
      {},
    );
    const response = { setHeader: vi.fn() } as unknown as Response;
    await expect(controller.list(response)).rejects.toMatchObject({ problem: { status: 503 } });
    await expect(
      controller.start({ provider: 'github', acceptTerms: true, rememberMe: false }, response),
    ).rejects.toMatchObject({ problem: { status: 503 } });
    expect(authority.startFederatedSignUp).not.toHaveBeenCalled();
  });
});
