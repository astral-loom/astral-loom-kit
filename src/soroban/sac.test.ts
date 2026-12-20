import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Address, Asset, Keypair, Networks, StrKey, scValToNative } from '@stellar/stellar-sdk';
import { SacClient, deriveSacContractId } from './sac';
import { StellarErrorCode, StellarKitError } from '../errors';

const readContractMock = vi.fn();

vi.mock('./helpers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./helpers')>();
  return {
    ...actual,
    readContract: (...args: unknown[]) => readContractMock(...args),
  };
});

const source = Keypair.random().publicKey();
const destination = Keypair.random().publicKey();
const issuer = Keypair.random().publicKey();

describe('SacClient', () => {
  beforeEach(() => {
    readContractMock.mockReset();
  });

  it('derives SAC contract IDs for native XLM and issued assets', () => {
    const xlm = new SacClient({ assetCode: 'XLM', network: 'testnet' });
    expect(xlm.contractId).toBe(Asset.native().contractId(Networks.TESTNET));

    const usdc = new SacClient({ assetCode: 'USDC', assetIssuer: issuer, network: 'testnet' });
    expect(usdc.contractId).toBe(new Asset('USDC', issuer).contractId(Networks.TESTNET));

    const byId = new SacClient({ contractId: usdc.contractId, network: 'testnet' });
    expect(byId.contractId).toBe(usdc.contractId);
  });

  it('rejects invalid constructor inputs', () => {
    expect(() => new SacClient({ assetCode: 'USDC', network: 'testnet' })).toThrow(StellarKitError);
    expect(() => new SacClient({ contractId: 'invalid', network: 'testnet' })).toThrow(
      StellarKitError,
    );
    expect(
      () => new SacClient({ assetCode: 'XLM', assetIssuer: issuer, network: 'testnet' }),
    ).toThrow(StellarKitError);
  });

  it('returns typed values from read helpers', async () => {
    const client = new SacClient({ assetCode: 'XLM', network: 'testnet' });
    readContractMock.mockResolvedValueOnce('Stellar');
    await expect(client.name()).resolves.toBe('Stellar');
    readContractMock.mockResolvedValueOnce('XLM');
    await expect(client.symbol()).resolves.toBe('XLM');
    readContractMock.mockResolvedValueOnce(7);
    await expect(client.decimals()).resolves.toBe(7);
    readContractMock.mockResolvedValueOnce(123456789n);
    await expect(client.balance(source)).resolves.toBe(123456789n);
    readContractMock.mockResolvedValueOnce(500n);
    await expect(client.allowance(source, destination)).resolves.toBe(500n);
    readContractMock.mockResolvedValueOnce(true);
    await expect(client.authorized(source)).resolves.toBe(true);
    expect(readContractMock).toHaveBeenCalledWith(
      expect.objectContaining({ method: 'balance', contractId: client.contractId }),
    );
  });

  it('maps read errors through StellarKitError', async () => {
    const client = new SacClient({ assetCode: 'XLM', network: 'testnet' });
    readContractMock.mockRejectedValueOnce(new Error('rpc down'));
    await expect(client.balance(source)).rejects.toBeInstanceOf(StellarKitError);
    await expect(client.balance('bad-address')).rejects.toBeInstanceOf(StellarKitError);
  });

  it('prepares transfer transactions with i128 and address arguments', () => {
    const client = new SacClient({ assetCode: 'USDC', assetIssuer: issuer, network: 'testnet' });
    const tx = client.prepareTransfer({
      from: source,
      to: destination,
      amount: '1.5',
      decimals: 2,
      sourceSequence: '1',
    });
    const op = tx.operations[0];
    expect(op?.type).toBe('invokeHostFunction');
    const invokeArgs = (
      op as unknown as {
        func: {
          invokeContract: {
            args: ReturnType<typeof Address.prototype.toScVal>[];
            functionName: { toString(): string };
          };
        };
      }
    ).func.invokeContract;
    expect(String(invokeArgs.functionName)).toBe('transfer');
    expect(Address.fromScVal(invokeArgs.args[0]!).toString()).toBe(source);
    expect(Address.fromScVal(invokeArgs.args[1]!).toString()).toBe(destination);
    expect(scValToNative(invokeArgs.args[2]!)).toBe(150n);
  });

  it('prepares approve and burn transactions', () => {
    const client = new SacClient({
      contractId: StrKey.encodeContract(Buffer.alloc(32, 9)),
      network: 'testnet',
    });
    const approveTx = client.prepareApprove({
      from: source,
      spender: destination,
      amount: 42n,
      expirationLedger: 1000,
      sourceSequence: '2',
    });
    const approveOp = approveTx.operations[0] as unknown as {
      func: { invokeContract: { functionName: { toString(): string }; args: never[] } };
    };
    expect(String(approveOp.func.invokeContract.functionName)).toBe('approve');
    expect(approveOp.func.invokeContract.args).toHaveLength(4);

    const burnTx = client.prepareBurn({ from: source, amount: '7', sourceSequence: '3' });
    const burnOp = burnTx.operations[0] as unknown as {
      func: { invokeContract: { functionName: { toString(): string }; args: never[] } };
    };
    expect(String(burnOp.func.invokeContract.functionName)).toBe('burn');
    expect(burnOp.func.invokeContract.args).toHaveLength(2);
  });

  it('rejects invalid amounts and addresses with StellarKitError', () => {
    const client = new SacClient({ assetCode: 'XLM', network: 'testnet' });
    expect(() =>
      client.prepareTransfer({
        from: source,
        to: destination,
        amount: '1.234',
        decimals: 2,
        sourceSequence: '1',
      }),
    ).toThrow(StellarKitError);
    expect(() =>
      client.prepareTransfer({
        from: 'not-an-address',
        to: destination,
        amount: 1n,
        sourceSequence: '1',
      }),
    ).toThrow(StellarKitError);
    expect(() =>
      client.prepareApprove({
        from: source,
        spender: destination,
        amount: 1n,
        expirationLedger: -1,
        sourceSequence: '1',
      }),
    ).toThrow(StellarKitError);
  });
});

describe('deriveSacContractId', () => {
  it('derives official native XLM SAC IDs for mainnet, testnet, and futurenet', () => {
    expect(deriveSacContractId({ assetCode: 'XLM', network: 'mainnet' })).toBe(
      'CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA',
    );
    expect(deriveSacContractId({ assetCode: 'XLM', network: 'testnet' })).toBe(
      'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC',
    );
    expect(deriveSacContractId({ assetCode: 'XLM', network: 'futurenet' })).toBe(
      'CB64D3G7SM2RTH6JSGG34DDTFTQ5CFDKVDZJZSODMCX4NJ2HV2KN7OHT',
    );
  });

  it('derives issued asset IDs and treats XLM with an issuer as issued', () => {
    const issuer = Keypair.random().publicKey();
    const issued = deriveSacContractId({
      assetCode: 'USDC',
      assetIssuer: issuer,
      network: 'testnet',
    });
    expect(issued).toBe(new Asset('USDC', issuer).contractId('Test SDF Network ; September 2015'));
    expect(StrKey.isValidContract(issued)).toBe(true);

    const xlmWithIssuer = deriveSacContractId({
      assetCode: 'XLM',
      assetIssuer: issuer,
      network: 'testnet',
    });
    expect(xlmWithIssuer).not.toBe(deriveSacContractId({ assetCode: 'XLM', network: 'testnet' }));
    expect(xlmWithIssuer).toBe(
      new Asset('XLM', issuer).contractId('Test SDF Network ; September 2015'),
    );
  });

  it('rejects invalid codes, issuers, missing issuers, and unknown networks', () => {
    for (const fn of [
      () => deriveSacContractId({ assetCode: 'USDC', network: 'testnet' }),
      () => deriveSacContractId({ assetCode: '', network: 'testnet' }),
      () =>
        deriveSacContractId({
          assetCode: 'BAD CODE',
          assetIssuer: Keypair.random().publicKey(),
          network: 'testnet',
        }),
      () => deriveSacContractId({ assetCode: 'USDC', assetIssuer: 'INVALID', network: 'testnet' }),
      () => deriveSacContractId({ assetCode: 'XLM', network: 'unknown-net' }),
    ]) {
      expect(fn).toThrow(StellarKitError);
      try {
        fn();
      } catch (error) {
        expect(error).toBeInstanceOf(StellarKitError);
        expect((error as StellarKitError).code).toBe(StellarErrorCode.INVALID_INPUT);
      }
    }
  });
});
