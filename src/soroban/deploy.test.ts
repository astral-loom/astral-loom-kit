import { describe, it, expect, vi } from 'vitest';
import { Keypair, Networks, SorobanDataBuilder, Transaction, xdr, rpc } from '@stellar/stellar-sdk';
import {
  buildDeployContractTx,
  buildUploadWasmTx,
  deriveContractId,
  prepareDeployContractTx,
  prepareUploadWasmTx,
} from './deploy';
import { StellarErrorCode, StellarKitError } from '../errors';

const validWasm = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
const source = Keypair.random().publicKey();
const deployer = Keypair.random().publicKey();
const wasmHash = new Uint8Array(32).fill(9);
const salt = new Uint8Array(32).fill(3);

function sampleTransactionData() {
  return new xdr.SorobanTransactionData({
    ext: xdr.SorobanTransactionDataExt.v0(),
    resources: new xdr.SorobanResources({
      footprint: new xdr.LedgerFootprint({ readOnly: [], readWrite: [] }),
      instructions: 0,
      diskReadBytes: 0,
      writeBytes: 0,
    }),
    resourceFee: 0n,
  });
}

describe('Soroban deployments', () => {
  describe('buildUploadWasmTx', () => {
    it('builds an invokeHostFunction upload transaction', () => {
      const tx = buildUploadWasmTx({
        wasm: validWasm,
        source,
        sourceSequence: '1',
        network: 'testnet',
      });
      expect(tx).toBeInstanceOf(Transaction);
      expect(tx.networkPassphrase).toBe(Networks.TESTNET);
      expect(tx.operations[0]!.type).toBe('invokeHostFunction');
    });

    it('rejects invalid WASM buffers with StellarKitError', () => {
      expect(() =>
        buildUploadWasmTx({
          wasm: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]),
          source,
          sourceSequence: '1',
          network: 'testnet',
        }),
      ).toThrow(StellarKitError);
      try {
        buildUploadWasmTx({
          wasm: new Uint8Array([0, 1, 2]),
          source,
          sourceSequence: '1',
          network: 'testnet',
        });
      } catch (error) {
        expect(error).toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
      }
    });
  });

  describe('buildDeployContractTx', () => {
    it('builds deploy transactions with and without constructor args', () => {
      const plain = buildDeployContractTx({
        deployer,
        wasmHash,
        salt,
        source,
        sourceSequence: '1',
        network: 'testnet',
      });
      expect(plain.operations[0]!.type).toBe('invokeHostFunction');

      const withArgs = buildDeployContractTx({
        deployer,
        wasmHash,
        salt,
        constructorArgs: [xdr.ScVal.scvU32(42)],
        source,
        sourceSequence: '2',
        network: 'testnet',
      });
      expect(withArgs.operations[0]!.type).toBe('invokeHostFunction');
    });

    it('rejects invalid deployer, hash, salt, and constructor args', () => {
      const base = { source, sourceSequence: '1', network: 'testnet' as const };
      expect(() => buildDeployContractTx({ ...base, deployer: 'BAD', wasmHash, salt })).toThrow(
        StellarKitError,
      );
      expect(() =>
        buildDeployContractTx({ ...base, deployer, wasmHash: new Uint8Array(16), salt }),
      ).toThrow(StellarKitError);
      expect(() =>
        buildDeployContractTx({ ...base, deployer, wasmHash, salt: new Uint8Array(5) }),
      ).toThrow(StellarKitError);
      expect(() =>
        buildDeployContractTx({
          ...base,
          deployer,
          wasmHash,
          salt,
          constructorArgs: ['not-scval' as unknown as xdr.ScVal],
        }),
      ).toThrow(StellarKitError);
    });
  });

  describe('deriveContractId', () => {
    it('derives a deterministic C... contract ID from deployer, salt, and network', () => {
      const first = deriveContractId({ deployer, salt, network: 'testnet' });
      const second = deriveContractId({ deployer, salt, network: 'testnet' });
      expect(first).toBe(second);
      expect(first.startsWith('C')).toBe(true);
      expect(first).toHaveLength(56);

      const otherSalt = deriveContractId({
        deployer,
        salt: new Uint8Array(32).fill(4),
        network: 'testnet',
      });
      expect(otherSalt).not.toBe(first);

      const mainnet = deriveContractId({ deployer, salt, network: 'mainnet' });
      expect(mainnet).not.toBe(first);
    });

    it('rejects invalid deployer keys and salt lengths', () => {
      expect(() => deriveContractId({ deployer: 'INVALID', salt, network: 'testnet' })).toThrow(
        StellarKitError,
      );
      expect(() =>
        deriveContractId({ deployer, salt: new Uint8Array(31), network: 'testnet' }),
      ).toThrow(StellarKitError);
    });
  });

  describe('prepareUploadWasmTx / prepareDeployContractTx', () => {
    it('simulates and assembles via RPC', async () => {
      const data = sampleTransactionData();
      const mockServer = {
        simulateTransaction: vi.fn().mockResolvedValue({
          _parsed: true,
          id: '1',
          latestLedger: 10,
          minResourceFee: '100',
          transactionData: new SorobanDataBuilder(data),
          result: { retval: xdr.ScVal.scvVoid(), auth: [] },
        }),
      } as unknown as rpc.Server;

      const uploadTx = await prepareUploadWasmTx({
        wasm: validWasm,
        source,
        sourceSequence: '1',
        network: 'testnet',
        server: mockServer,
      });
      expect(uploadTx.operations[0]!.type).toBe('invokeHostFunction');
      expect(mockServer.simulateTransaction).toHaveBeenCalledTimes(1);

      const deployTx = await prepareDeployContractTx({
        deployer,
        wasmHash,
        salt,
        constructorArgs: [xdr.ScVal.scvU32(1)],
        source,
        sourceSequence: '1',
        network: 'testnet',
        server: mockServer,
      });
      expect(deployTx.operations[0]!.type).toBe('invokeHostFunction');
      expect(mockServer.simulateTransaction).toHaveBeenCalledTimes(2);
    });

    it('maps simulation errors to StellarKitError', async () => {
      const mockServer = {
        simulateTransaction: vi.fn().mockResolvedValue({
          id: '1',
          latestLedger: 10,
          error: 'HostError: boom',
        }),
      } as unknown as rpc.Server;

      await expect(
        prepareUploadWasmTx({
          wasm: validWasm,
          source,
          sourceSequence: '1',
          network: 'testnet',
          server: mockServer,
        }),
      ).rejects.toBeInstanceOf(StellarKitError);

      const restoreServer = {
        simulateTransaction: vi.fn().mockResolvedValue({
          id: '2',
          latestLedger: 10,
          minResourceFee: '100',
          transactionData: sampleTransactionData(),
          restorePreamble: { minResourceFee: '500', transactionData: sampleTransactionData() },
        }),
      } as unknown as rpc.Server;

      await expect(
        prepareDeployContractTx({
          deployer,
          wasmHash,
          salt,
          source,
          sourceSequence: '1',
          network: 'testnet',
          server: restoreServer,
        }),
      ).rejects.toMatchObject({ code: StellarErrorCode.RESTORE_REQUIRED });
    });
  });
});
