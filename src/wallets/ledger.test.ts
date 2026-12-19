import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  StrKey,
  Transaction,
  TransactionBuilder,
} from '@stellar/stellar-sdk';
import { LedgerAdapter, Transport } from './ledger';
import { StellarErrorCode, StellarKitError } from '../errors';

function getTestItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected test item at index ${index}`);
  return item;
}

function buildClassicTransaction(passphrase: string): Transaction {
  return new TransactionBuilder(new Account(Keypair.random().publicKey(), '10'), {
    fee: '100',
    networkPassphrase: passphrase,
  })
    .addOperation(
      Operation.payment({
        destination: Keypair.random().publicKey(),
        asset: Asset.native(),
        amount: '15',
      }),
    )
    .setTimeout(180)
    .build();
}

function buildSorobanTransaction(passphrase: string): Transaction {
  const builder = new TransactionBuilder(new Account(Keypair.random().publicKey(), '12'), {
    fee: '100',
    networkPassphrase: passphrase,
  }).addOperation(
    Operation.invokeContractFunction({
      contract: StrKey.encodeContract(Buffer.alloc(32, 1)),
      function: 'hello',
      args: [],
    }),
  );
  for (let index = 0; index < 4; index += 1) {
    builder.addOperation(
      Operation.payment({
        destination: Keypair.random().publicKey(),
        asset: Asset.native(),
        amount: '1',
      }),
    );
  }
  return builder.setTimeout(180).build();
}

function serializeExpectedPath(components: readonly number[]): Buffer {
  const buffer = Buffer.alloc(1 + components.length * 4);
  buffer.writeUInt8(components.length, 0);
  components.forEach((component, index) => {
    buffer.writeUInt32BE((component | 0x80000000) >>> 0, 1 + index * 4);
  });
  return buffer;
}

const SW_OK = Buffer.from([0x90, 0x00]);

describe('LedgerAdapter', () => {
  let adapter: LedgerAdapter;
  let send: ReturnType<typeof vi.fn>;
  let close: ReturnType<typeof vi.fn>;
  let signer: Keypair;
  let publicKeyResponse: Buffer;

  beforeEach(() => {
    signer = Keypair.random();
    publicKeyResponse = Buffer.concat([Buffer.from(signer.rawPublicKey()), SW_OK]);
    send = vi.fn();
    close = vi.fn().mockResolvedValue(undefined);
    const transport = { send, close } as unknown as Transport;
    adapter = new LedgerAdapter({ transportFactory: async () => transport });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  function mockDevice(transaction: Transaction): void {
    const transactionHash = Buffer.from(transaction.hash());
    send.mockImplementation(
      async (_cla: number, ins: number, _p1: number, p2: number): Promise<Buffer> => {
        if (ins === 0x02) {
          return publicKeyResponse;
        }
        if (ins === 0x04) {
          if (p2 === 0x00) {
            return Buffer.concat([Buffer.from(signer.sign(transactionHash)), SW_OK]);
          }
          return Buffer.from(SW_OK);
        }
        throw new Error('Unexpected APDU instruction');
      },
    );
  }

  it('connects with the default SEP-0005 path and reports connection state', async () => {
    mockDevice(buildClassicTransaction(Networks.TESTNET));

    await expect(adapter.isConnected()).resolves.toBe(false);
    await expect(adapter.connect()).resolves.toBe(signer.publicKey());

    expect(send).toHaveBeenCalledWith(0xe0, 0x02, 0x00, 0x00, serializeExpectedPath([44, 148, 0]));
    await expect(adapter.isConnected()).resolves.toBe(true);
    await expect(adapter.getPublicKey()).resolves.toBe(signer.publicKey());
  });

  it('uses custom BIP-32 paths and verifyOnDevice confirmation', async () => {
    const transport = { send, close } as unknown as Transport;
    const customAdapter = new LedgerAdapter({
      derivationPath: "44'/148'/5'",
      transportFactory: async () => transport,
    });
    send.mockResolvedValueOnce(publicKeyResponse);

    await expect(customAdapter.connect(true)).resolves.toBe(signer.publicKey());
    expect(send).toHaveBeenCalledWith(0xe0, 0x02, 0x00, 0x01, serializeExpectedPath([44, 148, 5]));

    expect(() => new LedgerAdapter({ derivationPath: 'not-a-path' })).toThrow(StellarKitError);
  });

  it('signs a classic transaction and attaches a valid decorated signature', async () => {
    const tx = buildClassicTransaction(Networks.TESTNET);
    mockDevice(tx);

    await adapter.connect();
    const signedXdr = await adapter.signTransaction(tx, 'testnet');

    const signed = TransactionBuilder.fromXDR(signedXdr, Networks.TESTNET);
    expect(signed.signatures).toHaveLength(1);
    const signature = getTestItem(signed.signatures, 0);
    expect(Buffer.from(signature.hint.toBytes())).toEqual(Buffer.from(signer.signatureHint()));
    expect(signer.verify(signed.hash(), signature.signature)).toBe(true);
  });

  it('signs a Soroban transaction across multiple APDU chunks', async () => {
    const tx = buildSorobanTransaction(Networks.TESTNET);
    mockDevice(tx);

    await adapter.connect();
    const signedXdr = await adapter.signTransaction(tx, 'testnet');

    const signed = TransactionBuilder.fromXDR(signedXdr, Networks.TESTNET);
    expect(signed.signatures).toHaveLength(1);
    const signature = getTestItem(signed.signatures, 0);
    expect(Buffer.from(signature.hint.toBytes())).toEqual(Buffer.from(signer.signatureHint()));
    expect(signer.verify(signed.hash(), signature.signature)).toBe(true);

    const signCalls = send.mock.calls.filter((call) => call[1] === 0x04);
    expect(signCalls.length).toBeGreaterThan(1);
    expect(signCalls[0]?.[2]).toBe(0x00);
    expect(signCalls[0]?.[3]).toBe(0x80);
    expect(signCalls[signCalls.length - 1]?.[3]).toBe(0x00);
  });

  it('maps APDU errors to StellarKitError codes', async () => {
    const tx = buildClassicTransaction(Networks.TESTNET);

    send.mockRejectedValueOnce({ statusCode: 0x6e00 });
    await expect(adapter.connect()).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof StellarKitError && error.code === StellarErrorCode.WALLET_NOT_INSTALLED,
    );
    expect(close).toHaveBeenCalledTimes(1);

    mockDevice(tx);
    await adapter.connect();

    send.mockRejectedValueOnce({ statusCode: 0x6985 });
    await expect(adapter.signTransaction(tx, 'testnet')).rejects.toMatchObject({
      code: StellarErrorCode.USER_REJECTED,
    });

    send.mockRejectedValueOnce({ statusCode: 0x6804 });
    await expect(adapter.signTransaction(tx, 'testnet')).rejects.toMatchObject({
      code: StellarErrorCode.NOT_AUTHORIZED,
    });

    send.mockResolvedValueOnce(Buffer.from([0x6e, 0x00]));
    await expect(adapter.getPublicKey()).resolves.toBe(signer.publicKey());
  });

  it('maps raw non-OK APDU status words', async () => {
    send.mockResolvedValueOnce(Buffer.from([0x6e, 0x00]));
    await expect(adapter.connect()).rejects.toMatchObject({
      code: StellarErrorCode.WALLET_NOT_INSTALLED,
    });
  });

  it('closes the transport and clears state on disconnect', async () => {
    mockDevice(buildClassicTransaction(Networks.TESTNET));
    await adapter.connect();

    await adapter.disconnect();

    expect(close).toHaveBeenCalledTimes(1);
    await expect(adapter.isConnected()).resolves.toBe(false);
    await expect(adapter.getPublicKey()).resolves.toBeNull();
  });
});
