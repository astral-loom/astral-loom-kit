import { describe, it, expect, vi } from 'vitest';
import { AlbedoAdapter } from './albedo';

const mocks = vi.hoisted(() => ({
  publicKey: vi.fn(),
  tx: vi.fn(),
}));

vi.mock('@albedo-link/intent', () => ({
  default: undefined,
  publicKey: mocks.publicKey,
  tx: mocks.tx,
}));

describe('AlbedoAdapter (module without default export)', () => {
  it('falls back to the module namespace when no default export exists', async () => {
    const adapter = new AlbedoAdapter();
    mocks.publicKey.mockResolvedValueOnce({ pubkey: 'GNAMESPACE' });

    await expect(adapter.connect()).resolves.toBe('GNAMESPACE');
    expect(mocks.publicKey).toHaveBeenCalledWith({});
  });
});
