import { describe, it, expect, vi } from 'vitest';
import { Asset, Keypair, Memo, Networks, Transaction } from '@stellar/stellar-sdk';
import {
  DEFAULT_TX_TIMEOUT,
  MAX_OPERATIONS_PER_TX,
  buildAndSignTransaction,
  buildBatchPayment,
  buildCreateAccount,
  buildPathPayment,
  buildPayment,
  buildTrustline,
} from './helpers';
import { StellarErrorCode, StellarKitError } from '../errors';
import type { WalletAdapter } from '../wallets';

function getTestItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected test item at index ${index}`);
  return item;
}
const source = Keypair.random().publicKey();
const destination = Keypair.random().publicKey();
const issuer = Keypair.random().publicKey();

describe('Transaction Helpers', () => {
  describe('buildPayment', () => {
    it('builds a native XLM payment with default timeout and optional memo', () => {
      const tx = buildPayment({
        source,
        sourceSequence: '100',
        destination,
        assetCode: 'XLM',
        amount: '25.5',
        network: 'testnet',
        memo: Memo.text('invoice-42'),
      });

      expect(tx).toBeInstanceOf(Transaction);
      expect(tx.networkPassphrase).toBe(Networks.TESTNET);
      expect(tx.operations).toHaveLength(1);
      expect(getTestItem(tx.operations, 0).type).toBe('payment');
      expect(Buffer.from(tx.memo.value as Uint8Array).toString('utf8')).toBe('invoice-42');
      expect(tx.timeBounds?.maxTime).not.toBe('0');
      expect(DEFAULT_TX_TIMEOUT).toBe(180);
    });

    it('supports "native" asset code and custom non-native assets', () => {
      const nativeTx = buildPayment({
        source,
        sourceSequence: '100',
        destination,
        assetCode: 'native',
        amount: '5',
        network: 'testnet',
        timeout: 0,
      });
      expect(nativeTx.timeBounds?.maxTime).toBe('0');

      const usdcTx = buildPayment({
        source,
        sourceSequence: '100',
        destination,
        assetCode: 'USDC',
        assetIssuer: issuer,
        amount: '10',
        network: 'mainnet',
      });
      expect(usdcTx.networkPassphrase).toBe(Networks.PUBLIC);
    });

    it('throws StellarKitError when non-native asset omits assetIssuer', () => {
      expect(() =>
        buildPayment({
          source,
          sourceSequence: '100',
          destination,
          assetCode: 'USDC',
          amount: '10',
          network: 'testnet',
        }),
      ).toThrow(StellarKitError);
    });
  });

  describe('buildCreateAccount', () => {
    it('builds a createAccount transaction', () => {
      const tx = buildCreateAccount({
        source,
        sourceSequence: '1',
        destination,
        startingBalance: '10',
        network: 'testnet',
      });

      expect(tx.operations).toHaveLength(1);
      expect(getTestItem(tx.operations, 0).type).toBe('createAccount');
      expect(tx.networkPassphrase).toBe(Networks.TESTNET);
    });

    it('throws StellarKitError on invalid destination key', () => {
      expect(() =>
        buildCreateAccount({
          source,
          sourceSequence: '1',
          destination: 'INVALID_KEY',
          startingBalance: '10',
          network: 'testnet',
        }),
      ).toThrow(StellarKitError);
    });
  });

  describe('buildTrustline', () => {
    it('builds a changeTrust transaction with optional limit', () => {
      const tx = buildTrustline({
        source,
        sourceSequence: '10',
        assetCode: 'USDC',
        assetIssuer: issuer,
        limit: '1000',
        network: 'testnet',
      });

      expect(tx.operations).toHaveLength(1);
      expect(getTestItem(tx.operations, 0).type).toBe('changeTrust');
    });

    it('throws StellarKitError for invalid asset issuer', () => {
      expect(() =>
        buildTrustline({
          source,
          sourceSequence: '10',
          assetCode: 'USDC',
          assetIssuer: 'BAD_ISSUER',
          network: 'testnet',
        }),
      ).toThrow(StellarKitError);
    });
  });

  describe('buildBatchPayment', () => {
    it('builds one payment operation per destination', () => {
      const d2 = Keypair.random().publicKey();
      const tx = buildBatchPayment({
        source,
        sourceSequence: '50',
        assetCode: 'XLM',
        destinations: [
          { destination, amount: '10' },
          { destination: d2, amount: '20' },
        ],
        network: 'testnet',
      });

      expect(tx.operations).toHaveLength(2);
      expect(tx.operations.every((op) => op.type === 'payment')).toBe(true);
    });

    it('rejects empty destinations and >100 destinations', () => {
      expect(() =>
        buildBatchPayment({
          source,
          sourceSequence: '50',
          assetCode: 'XLM',
          destinations: [],
          network: 'testnet',
        }),
      ).toThrow('at least one destination');

      const tooMany = Array.from({ length: MAX_OPERATIONS_PER_TX + 1 }, () => ({
        destination,
        amount: '1',
      }));
      expect(() =>
        buildBatchPayment({
          source,
          sourceSequence: '50',
          assetCode: 'XLM',
          destinations: tooMany,
          network: 'testnet',
        }),
      ).toThrow(`at most ${MAX_OPERATIONS_PER_TX}`);
    });
  });

  describe('buildPathPayment', () => {
    it('builds a pathPaymentStrictReceive transaction with intermediate path', () => {
      const eurAsset = new Asset('EURT', issuer);
      const tx = buildPathPayment({
        source,
        sourceSequence: '99',
        sendAssetCode: 'XLM',
        sendMax: '50',
        destination,
        destAssetCode: 'USDC',
        destAssetIssuer: issuer,
        destAmount: '10',
        path: [eurAsset],
        network: 'testnet',
      });

      expect(tx.operations).toHaveLength(1);
      expect(getTestItem(tx.operations, 0).type).toBe('pathPaymentStrictReceive');
    });

    it('defaults to an empty path when path is omitted', () => {
      const tx = buildPathPayment({
        source,
        sourceSequence: '99',
        sendAssetCode: 'XLM',
        sendMax: '50',
        destination,
        destAssetCode: 'XLM',
        destAmount: '10',
        network: 'testnet',
      });

      expect(tx.operations).toHaveLength(1);
      expect(tx.operations[0]!.type).toBe('pathPaymentStrictReceive');
    });

    it('throws StellarKitError for unknown network', () => {
      expect(() =>
        buildPathPayment({
          source,
          sourceSequence: '99',
          sendAssetCode: 'XLM',
          sendMax: '50',
          destination,
          destAssetCode: 'XLM',
          destAmount: '10',
          network: 'badnet' as 'testnet',
        }),
      ).toThrow(StellarKitError);
    });
  });

  describe('buildAndSignTransaction', () => {
    it('builds a transaction and signs it with the given wallet adapter', async () => {
      const adapter: WalletAdapter = {
        connect: vi.fn(),
        getPublicKey: vi.fn(),
        isConnected: vi.fn(),
        signTransaction: vi.fn().mockResolvedValue('SIGNED_XDR_BASE64'),
      };

      const result = await buildAndSignTransaction({
        build: () =>
          buildPayment({
            source,
            sourceSequence: '5',
            destination,
            assetCode: 'XLM',
            amount: '10',
            network: 'testnet',
          }),
        adapter,
        network: 'testnet',
      });

      expect(result.transaction).toBeInstanceOf(Transaction);
      expect(result.signedXdr).toBe('SIGNED_XDR_BASE64');
      expect(adapter.signTransaction).toHaveBeenCalledWith(result.transaction, 'testnet');
    });

    it('maps wallet signing rejections to StellarKitError', async () => {
      const adapter: WalletAdapter = {
        connect: vi.fn(),
        getPublicKey: vi.fn(),
        isConnected: vi.fn(),
        signTransaction: vi.fn().mockRejectedValue(new Error('User declined to sign')),
      };

      await expect(
        buildAndSignTransaction({
          build: () =>
            buildPayment({
              source,
              sourceSequence: '5',
              destination,
              assetCode: 'XLM',
              amount: '10',
              network: 'testnet',
            }),
          adapter,
          network: 'testnet',
        }),
      ).rejects.toMatchObject({
        code: StellarErrorCode.USER_REJECTED,
      });
    });
  });
});
