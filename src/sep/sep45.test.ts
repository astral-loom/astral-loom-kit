import {
  Address,
  authorizeEntry,
  Keypair,
  Networks,
  StellarToml,
  StrKey,
  xdr,
} from '@stellar/stellar-sdk';
import { afterEach, describe, it, vi, expect } from 'vitest';
import { authenticateSep45, StellarErrorCode, StellarKitError } from '../index';

function getTestItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected test item at index ${index}`);
  return item;
}
const account = StrKey.encodeContract(Buffer.alloc(32, 1));
const contract = StrKey.encodeContract(Buffer.alloc(32, 2));
const server = Keypair.random();
async function challenge(
  method = 'web_auth_verify',
  domain = 'anchor.example',
  badSignature = false,
) {
  const map = {
    account,
    home_domain: domain,
    nonce: 'abc',
    web_auth_domain: 'auth.example',
    web_auth_domain_account: server.publicKey(),
  };
  const args = [
    xdr.ScVal.scvMap(
      Object.entries(map).map(
        ([k, v]) =>
          new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: xdr.ScVal.scvString(v) }),
      ),
    ),
  ];
  const rootInvocation = new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(contract).toScAddress(),
        functionName: method,
        args,
      }),
    ),
    subInvocations: [],
  });
  const entry = (address: string) =>
    new xdr.SorobanAuthorizationEntry({
      rootInvocation,
      credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
        new xdr.SorobanAddressCredentials({
          address: new Address(address).toScAddress(),
          nonce: 7n,
          signatureExpirationLedger: 0,
          signature: xdr.ScVal.scvVoid(),
        }),
      ),
    });
  const signed = await authorizeEntry(
    entry(server.publicKey()),
    server,
    123,
    badSignature ? Networks.PUBLIC : Networks.TESTNET,
  );
  const authorization_entries = xdr.encodeArray(
    xdr.SorobanAuthorizationEntry,
    [entry(account), signed],
    'base64',
  );
  vi.spyOn(StellarToml.Resolver, 'resolve').mockResolvedValue({
    WEB_AUTH_CONTRACT_ID: contract,
    WEB_AUTH_FOR_CONTRACTS_ENDPOINT: 'https://auth.example/auth',
    SIGNING_KEY: server.publicKey(),
  });
  const fetchFn = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ authorization_entries }))
    .mockResolvedValueOnce(Response.json({ token: 'example' }));
  const signAuthEntries = vi.fn(async (entries: xdr.SorobanAuthorizationEntry[]) => entries);
  return {
    fetchFn,
    signAuthEntries,
    domain: 'anchor.example',
    contractAccountId: account,
    network: 'testnet' as const,
  };
}
afterEach(() => {
  vi.restoreAllMocks();
});
describe('SEP-45', () => {
  it('authenticates a contract with no additional signature requirement', async () => {
    const options = await challenge();
    expect(await authenticateSep45(options)).toBe('example');
    expect(getTestItem(options.signAuthEntries.mock.calls, 0)[0]).toHaveLength(1);
    expect(getTestItem(options.fetchFn.mock.calls, 1)[1]?.method).toBe('POST');
  });
  it.each([
    ['transfer', 'anchor.example', false],
    ['web_auth_verify', 'wrong.example', false],
    ['web_auth_verify', 'anchor.example', true],
  ] as const)('blocks tampered challenges before signing', async (method, domain, bad) => {
    const options = await challenge(method, domain, bad);
    await expect(authenticateSep45(options)).rejects.toMatchObject({
      code: StellarErrorCode.BAD_AUTH,
    });
    await expect(authenticateSep45(options)).rejects.toBeInstanceOf(StellarKitError);
    expect(options.signAuthEntries).not.toHaveBeenCalled();
    expect(options.fetchFn).toHaveBeenCalledTimes(1);
  });
});
