import { describe, expect, it, vi } from 'vitest';

import { CountDesktopHandoffRedemption } from './count-desktop-handoff-redemption.use-case.js';

describe('CountDesktopHandoffRedemption', () => {
  it('counts the redemption on the pseudonym of the address under its own key', async () => {
    const consume = vi.fn().mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
    const counting = new CountDesktopHandoffRedemption(
      { consume, peek: vi.fn() },
      { pseudonymize: (address: string) => `hashed-${address}` },
    );

    await expect(counting.execute('203.0.113.7')).resolves.toEqual({
      allowed: true,
      retryAfterSeconds: 0,
    });
    expect(consume).toHaveBeenCalledExactlyOnceWith(
      'desktop-handoff-redemption:hashed-203.0.113.7',
    );
  });
});
