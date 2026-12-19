import { afterEach, describe, expect, it, vi } from 'vitest';
import { Asset, Networks, StrKey } from '@stellar/stellar-sdk';
import { AssetRegistry, StellarKitError } from '../index';

const issuer = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 3));
const usd = {
  code: 'USD',
  issuer,
  name: 'Dollar',
  domain: 'anchor.example',
  icon: 'https://anchor.example/icon.png',
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
describe('AssetRegistry', () => {
  it('indexes native and issued SACs on the selected network', async () => {
    const r = new AssetRegistry('testnet');
    await r.load({ assets: [usd, { ...usd, name: 'ignored' }] });
    expect(r.get(Asset.native().contractId(Networks.TESTNET))).toBe(r.get('XLM'));
    const id = new Asset('USD', issuer).contractId(Networks.TESTNET);
    expect(r.get(id)).toMatchObject({ ...usd, decimals: 7 });
    expect(r.get('USD:' + issuer)).toBe(r.get(id));
    for (const term of ['usD', 'doll', 'ANCHOR']) expect(r.search(term)).toEqual([r.get(id)]);
  });
  it('skips malformed rows and keeps contract-only tokens', async () => {
    const r = new AssetRegistry();
    const contract = StrKey.encodeContract(Buffer.alloc(32, 4));
    await r.load([
      null,
      { ...usd, issuer: 'bad' },
      { ...usd, icon: 'javascript:alert(1)' },
      { ...usd, icon: 'http://example.org' },
      { ...usd, icon: '%' },
      { ...usd, contract },
      { ...usd, decimals: -1 },
      { ...usd, decimals: 300 },
      { ...usd, name: 123 },
      { ...usd, domain: 123 },
      { ...usd, icon: 123 },
      { ...usd, contract: 'other-contract', contractId: contract },
      { contract, name: 'Gold', decimals: 3 },
    ]);
    expect(r.search('')).toHaveLength(2);
    expect(r.get(contract)).toMatchObject({ name: 'Gold', decimals: 3 });
    expect(r.get('USD:' + issuer)).toBeUndefined();
  });
  it('rejects payloads without an assets array', async () => {
    const r = new AssetRegistry();
    await expect(r.load({ assets: 'not-an-array' as unknown as unknown[] })).rejects.toThrow(
      'Missing assets array',
    );
    await expect(r.load(null as unknown as readonly unknown[])).rejects.toThrow(
      'Missing assets array',
    );
  });
  it('expires cached URLs and preserves the previous list on failure', async () => {
    let currentTime = 1_000;
    const clock = { now: () => currentTime };
    const request = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ assets: [usd] }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    vi.stubGlobal('fetch', request);
    const r = new AssetRegistry('testnet', 100, clock);
    const url = 'https://anchor.example/list';
    await r.load(url);
    await r.load([]);
    await r.load(url);
    expect(request).toHaveBeenCalledTimes(1);
    currentTime += 100;
    await expect(r.load(url)).rejects.toBeInstanceOf(StellarKitError);
    expect(request).toHaveBeenCalledTimes(2);
    expect(r.search('dollar')).toHaveLength(1);
  });
  it('rejects insecure sources before fetching', async () => {
    const request = vi.fn();
    vi.stubGlobal('fetch', request);
    await expect(new AssetRegistry().load('http://anchor.example/list')).rejects.toBeInstanceOf(
      StellarKitError,
    );
    expect(request).not.toHaveBeenCalled();
  });
});
