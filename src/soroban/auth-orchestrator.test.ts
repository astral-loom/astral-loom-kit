import { describe, it, expect, vi } from 'vitest';
import { Address, hash, Keypair, Networks, StrKey, xdr } from '@stellar/stellar-sdk';
import { signAuthEntriesForTx } from './auth-orchestrator';
import { StellarErrorCode, StellarKitError } from '../errors';

const CONTRACT = StrKey.encodeContract(Buffer.alloc(32, 7));

function invocation(fn = 'transfer'): xdr.SorobanAuthorizedInvocation {
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(CONTRACT).toScAddress(),
        functionName: fn,
        args: [],
      }),
    ),
    subInvocations: [],
  });
}

function addressEntry(
  address: string,
  nonce = 1n,
  signature: xdr.ScVal = xdr.ScVal.scvVoid(),
): xdr.SorobanAuthorizationEntry {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(address).toScAddress(),
        nonce: xdr.Int64.fromString(nonce.toString()),
        signatureExpirationLedger: 0,
        signature,
      }),
    ),
    rootInvocation: invocation(),
  });
}

function sourceEntry(): xdr.SorobanAuthorizationEntry {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: invocation('swap'),
  });
}

function simulation(auth: xdr.SorobanAuthorizationEntry[], latestLedger = 1_000) {
  return { latestLedger, result: { auth, retval: xdr.ScVal.scvVoid() } };
}

function credentialsOf(entry: xdr.SorobanAuthorizationEntry) {
  const { credentials } = entry;
  if (credentials.type !== 'sorobanCredentialsAddress') throw new Error('not an address entry');
  return credentials.address;
}

function isSigned(entry: xdr.SorobanAuthorizationEntry): boolean {
  return credentialsOf(entry).signature.type !== 'scvVoid';
}

describe('signAuthEntriesForTx', () => {
  const alice = Keypair.random();
  const bob = Keypair.random();

  it('signs each address entry with its own signer, in entry order, and leaves the source entry alone', async () => {
    const order: string[] = [];
    const bobSigner = vi.fn(async (preimage: xdr.HashIdPreimage) => {
      order.push('bob');
      return bob.sign(hash(preimage.toXDR()));
    });
    const aliceSigner = vi.fn(async (preimage: xdr.HashIdPreimage) => {
      order.push('alice');
      return { signature: alice.sign(hash(preimage.toXDR())), publicKey: alice.publicKey() };
    });
    const entries = [
      addressEntry(bob.publicKey()),
      sourceEntry(),
      addressEntry(alice.publicKey(), 2n),
    ];

    const signed = await signAuthEntriesForTx({
      simulation: simulation(entries),
      signers: { [alice.publicKey()]: aliceSigner, [bob.publicKey()]: bobSigner },
      network: 'testnet',
    });

    expect(order).toEqual(['bob', 'alice']);
    expect(signed).toHaveLength(3);
    expect(isSigned(signed[0]!)).toBe(true);
    expect(signed[1]).toBe(entries[1]);
    expect(isSigned(signed[2]!)).toBe(true);
    // Default expiration: the simulation's ledger plus the default window.
    expect(credentialsOf(signed[0]!).signatureExpirationLedger).toBe(1_000 + 100);
  });

  it('accepts a Keypair as a signer and an explicit expiration ledger', async () => {
    const signed = await signAuthEntriesForTx({
      simulation: simulation([addressEntry(alice.publicKey())]),
      signers: { [alice.publicKey()]: alice },
      network: 'testnet',
      expirationLedger: 5_000,
    });
    expect(isSigned(signed[0]!)).toBe(true);
    expect(credentialsOf(signed[0]!).signatureExpirationLedger).toBe(5_000);
  });

  it('skips an entry that already carries a signature', async () => {
    const preSigned = addressEntry(bob.publicKey(), 1n, xdr.ScVal.scvVec([]));
    const signer = vi.fn();
    const signed = await signAuthEntriesForTx({
      simulation: simulation([preSigned]),
      signers: { [bob.publicKey()]: signer },
      network: 'testnet',
    });
    expect(signer).not.toHaveBeenCalled();
    expect(signed[0]).toBe(preSigned);
  });

  it('names every missing signer before signing anything', async () => {
    const carol = Keypair.random();
    const aliceSigner = vi.fn();
    const error = await signAuthEntriesForTx({
      simulation: simulation([
        addressEntry(alice.publicKey()),
        addressEntry(bob.publicKey()),
        addressEntry(carol.publicKey()),
      ]),
      signers: { [alice.publicKey()]: aliceSigner },
      network: 'testnet',
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(StellarKitError);
    expect((error as StellarKitError).code).toBe(StellarErrorCode.BAD_AUTH);
    expect((error as StellarKitError).message).toContain(bob.publicKey());
    expect((error as StellarKitError).message).toContain(carol.publicKey());
    expect(aliceSigner).not.toHaveBeenCalled();
  });

  it('maps a signer that rejects to USER_REJECTED and names the address', async () => {
    const error = await signAuthEntriesForTx({
      simulation: simulation([addressEntry(alice.publicKey())]),
      signers: {
        [alice.publicKey()]: async () => {
          throw new Error('User rejected the request');
        },
      },
      network: 'testnet',
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(StellarKitError);
    expect((error as StellarKitError).code).toBe(StellarErrorCode.USER_REJECTED);
    expect((error as StellarKitError).message).toContain(alice.publicKey());
  });

  it('refuses a signature made by the wrong key', async () => {
    const error = await signAuthEntriesForTx({
      simulation: simulation([addressEntry(alice.publicKey())]),
      signers: {
        [alice.publicKey()]: async (preimage: xdr.HashIdPreimage) =>
          bob.sign(hash(preimage.toXDR())),
      },
      network: 'testnet',
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(StellarKitError);
    expect((error as StellarKitError).message).toContain(alice.publicKey());
  });

  it.each([0, -5, 1.5, Number.NaN])('rejects expirationLedger %s', async (expirationLedger) => {
    const error = await signAuthEntriesForTx({
      simulation: simulation([addressEntry(alice.publicKey())]),
      signers: { [alice.publicKey()]: alice },
      network: 'testnet',
      expirationLedger,
    }).catch((e: unknown) => e);
    expect((error as StellarKitError).code).toBe(StellarErrorCode.INVALID_INPUT);
  });

  it('needs an expiration when the simulation has no latest ledger', async () => {
    const error = await signAuthEntriesForTx({
      simulation: { result: { auth: [addressEntry(alice.publicKey())] } },
      signers: { [alice.publicKey()]: alice },
      network: 'testnet',
    }).catch((e: unknown) => e);
    expect((error as StellarKitError).code).toBe(StellarErrorCode.INVALID_INPUT);
  });

  it('returns an empty list when the simulation needs no auth', async () => {
    await expect(
      signAuthEntriesForTx({ simulation: simulation([]), signers: {}, network: 'testnet' }),
    ).resolves.toEqual([]);
  });

  it('signs for the network it is given', async () => {
    const entries = [addressEntry(alice.publicKey())];
    const onTestnet = await signAuthEntriesForTx({
      simulation: simulation(entries),
      signers: { [alice.publicKey()]: alice },
      network: 'testnet',
    });
    const onMainnet = await signAuthEntriesForTx({
      simulation: simulation(entries),
      signers: { [alice.publicKey()]: alice },
      network: 'mainnet',
    });
    const sig = (e: xdr.SorobanAuthorizationEntry) => credentialsOf(e).signature.toXDR('base64');
    expect(sig(onTestnet[0]!)).not.toBe(sig(onMainnet[0]!));
    expect(Networks.TESTNET).not.toBe(Networks.PUBLIC);
  });
});
