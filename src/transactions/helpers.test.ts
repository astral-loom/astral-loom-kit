import { describe, it, expect, vi } from 'vitest';
import {
  Account,
  Asset,
  Keypair,
  Memo,
  MuxedAccount,
  Networks,
  StrKey,
  Transaction,
} from '@stellar/stellar-sdk';
import {
  DEFAULT_TX_TIMEOUT,
  MAX_OPERATIONS_PER_TX,
  buildAndSignTransaction,
  buildBatchPayment,
  buildCreateAccount,
  buildPathPayment,
  buildPayment,
  buildTrustline,
  validateStellarAmount,
} from './helpers';
import { verifyTransactionNetwork } from './validation';
import { StellarErrorCode, StellarKitError } from '../errors';
import type { WalletAdapter } from '../wallets';

const sourceKeypair = Keypair.random();
const source = sourceKeypair.publicKey();
const destination = Keypair.random().publicKey();
const issuer = Keypair.random().publicKey();
const muxedSource = new MuxedAccount(new Account(source, '1'), '12345').accountId();
const muxedDestination = new MuxedAccount(new Account(destination, '1'), '67890').accountId();
const contractId = StrKey.encodeContract(Buffer.alloc(32, 11));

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
      expect(tx.operations[0].type).toBe('payment');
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
      expect(tx.operations[0].type).toBe('createAccount');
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
      expect(tx.operations[0].type).toBe('changeTrust');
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
      expect(tx.operations[0].type).toBe('pathPaymentStrictReceive');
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

    it('accepts matching network passphrases across mainnet, testnet, and futurenet (#162)', async () => {
      for (const network of ['mainnet', 'testnet', 'futurenet'] as const) {
        const adapter: WalletAdapter = {
          connect: vi.fn(),
          getPublicKey: vi.fn(),
          isConnected: vi.fn(),
          signTransaction: vi.fn().mockResolvedValue(`SIGNED_${network}`),
        };

        const tx = buildPayment({
          source,
          sourceSequence: '5',
          destination,
          assetCode: 'XLM',
          amount: '10',
          network,
        });

        const res = await buildAndSignTransaction({
          build: () => tx,
          adapter,
          network,
        });

        expect(res.signedXdr).toBe(`SIGNED_${network}`);
        expect(adapter.signTransaction).toHaveBeenCalledTimes(1);
      }
    });

    it('rejects cross-network passphrase mismatches before prompting the wallet (#162)', async () => {
      const pairs = [
        ['testnet', 'mainnet'],
        ['mainnet', 'testnet'],
        ['futurenet', 'mainnet'],
        ['testnet', 'futurenet'],
      ] as const;

      for (const [builtNetwork, targetNetwork] of pairs) {
        const adapter: WalletAdapter = {
          connect: vi.fn(),
          getPublicKey: vi.fn(),
          isConnected: vi.fn(),
          signTransaction: vi.fn(),
        };

        const tx = buildPayment({
          source,
          sourceSequence: '5',
          destination,
          assetCode: 'XLM',
          amount: '10',
          network: builtNetwork,
        });

        await expect(
          buildAndSignTransaction({
            build: () => tx,
            adapter,
            network: targetNetwork,
          }),
        ).rejects.toMatchObject({
          code: StellarErrorCode.NETWORK_MISMATCH,
        });

        expect(adapter.signTransaction).not.toHaveBeenCalled();
      }
    });

    it('catches cross-network signed base64 XDR strings and malformed XDRs (#162)', async () => {
      const adapter: WalletAdapter = {
        connect: vi.fn(),
        getPublicKey: vi.fn(),
        isConnected: vi.fn(),
        signTransaction: vi.fn(),
      };

      const testnetTx = buildPayment({
        source,
        sourceSequence: '5',
        destination,
        assetCode: 'XLM',
        amount: '10',
        network: 'testnet',
      });
      testnetTx.sign(sourceKeypair);
      const signedTestnetXdr = testnetTx.toXDR();

      // Matching XDR passes verification
      expect(verifyTransactionNetwork(signedTestnetXdr, 'testnet')).toBeInstanceOf(Transaction);

      // Mismatched XDR fails with NETWORK_MISMATCH before wallet prompt
      await expect(
        buildAndSignTransaction({
          build: () => signedTestnetXdr,
          adapter,
          network: 'mainnet',
        }),
      ).rejects.toMatchObject({
        code: StellarErrorCode.NETWORK_MISMATCH,
      });
      expect(adapter.signTransaction).not.toHaveBeenCalled();

      // Malformed XDR fails with TRANSACTION_MALFORMED
      await expect(
        buildAndSignTransaction({
          build: () => 'NOT_VALID_XDR!!!',
          adapter,
          network: 'testnet',
        }),
      ).rejects.toMatchObject({
        code: StellarErrorCode.TRANSACTION_MALFORMED,
      });
      expect(adapter.signTransaction).not.toHaveBeenCalled();
    });
  });

  describe('Strict StrKey validation & SEP-0023 muxed accounts (#159)', () => {
    it('supports valid M... muxed addresses for source and payment destinations', () => {
      const singleTx = buildPayment({
        source: muxedSource,
        sourceSequence: '10',
        destination: muxedDestination,
        assetCode: 'XLM',
        amount: '12.5',
        network: 'testnet',
      });
      expect(singleTx).toBeInstanceOf(Transaction);
      expect(singleTx.operations).toHaveLength(1);

      const batchTx = buildBatchPayment({
        source: muxedSource,
        sourceSequence: '11',
        assetCode: 'XLM',
        destinations: [
          { destination, amount: '5' },
          { destination: muxedDestination, amount: '7.25' },
        ],
        network: 'testnet',
      });
      expect(batchTx.operations).toHaveLength(2);

      const pathTx = buildPathPayment({
        source: muxedSource,
        sourceSequence: '12',
        sendAssetCode: 'XLM',
        sendMax: '50',
        destination: muxedDestination,
        destAssetCode: 'USDC',
        destAssetIssuer: issuer,
        destAmount: '10',
        network: 'testnet',
      });
      expect(pathTx.operations).toHaveLength(1);
    });

    it('fails fast with StellarKitError naming the invalid StrKey field', () => {
      const assertFieldError = (fn: () => unknown, field: string) => {
        try {
          fn();
          expect.unreachable(`Expected error mentioning "${field}"`);
        } catch (error) {
          expect(error).toBeInstanceOf(StellarKitError);
          expect((error as StellarKitError).code).toBe(StellarErrorCode.TRANSACTION_MALFORMED);
          expect((error as StellarKitError).message).toContain(field);
        }
      };

      assertFieldError(
        () =>
          buildPayment({
            source: 'INVALID_SOURCE',
            sourceSequence: '1',
            destination,
            assetCode: 'XLM',
            amount: '10',
            network: 'testnet',
          }),
        'source',
      );

      assertFieldError(
        () =>
          buildPayment({
            source,
            sourceSequence: '1',
            destination: contractId,
            assetCode: 'XLM',
            amount: '10',
            network: 'testnet',
          }),
        'destination',
      );

      assertFieldError(
        () =>
          buildPayment({
            source,
            sourceSequence: '1',
            destination,
            assetCode: 'USDC',
            assetIssuer: muxedDestination,
            amount: '10',
            network: 'testnet',
          }),
        'assetIssuer',
      );

      // createAccount destination must be G... (M... muxed is rejected)
      assertFieldError(
        () =>
          buildCreateAccount({
            source,
            sourceSequence: '1',
            destination: muxedDestination,
            startingBalance: '10',
            network: 'testnet',
          }),
        'destination',
      );

      assertFieldError(
        () =>
          buildBatchPayment({
            source,
            sourceSequence: '1',
            assetCode: 'XLM',
            destinations: [
              { destination, amount: '5' },
              { destination: 'BAD_DEST', amount: '5' },
            ],
            network: 'testnet',
          }),
        'destinations[1].destination',
      );

      assertFieldError(
        () =>
          buildPathPayment({
            source,
            sourceSequence: '1',
            sendAssetCode: 'USD',
            sendAssetIssuer: 'BAD_SEND_ISSUER',
            sendMax: '50',
            destination,
            destAssetCode: 'XLM',
            destAmount: '10',
            network: 'testnet',
          }),
        'sendAssetIssuer',
      );

      assertFieldError(
        () =>
          buildPathPayment({
            source,
            sourceSequence: '1',
            sendAssetCode: 'XLM',
            sendMax: '50',
            destination,
            destAssetCode: 'USDC',
            destAssetIssuer: 'BAD_DEST_ISSUER',
            destAmount: '10',
            network: 'testnet',
          }),
        'destAssetIssuer',
      );
    });
  });

  describe('Strict Stellar amount validation (#161)', () => {
    const invalidAmounts = [
      '0',
      '0.0',
      '0.0000000',
      '-1',
      '-0.5',
      '1e2',
      '1E5',
      '1e-2',
      'NaN',
      'Infinity',
      '-Infinity',
      '0.00000001',
      '1.12345678',
      ' 10 ',
      ' 10',
      '10 ',
      '+10',
      '',
      '.5',
      '5.',
      'abc',
      '922337203685.4775808',
    ];

    it('accepts valid positive amounts and rejects every invalid pattern', () => {
      expect(validateStellarAmount('1')).toBe('1');
      expect(validateStellarAmount('0.0000001')).toBe('0.0000001');
      expect(validateStellarAmount('922337203685.4775807')).toBe('922337203685.4775807');
      expect(validateStellarAmount('0', { allowZero: true })).toBe('0');

      for (const bad of invalidAmounts) {
        expect(() => validateStellarAmount(bad)).toThrow(StellarKitError);
      }
    });

    it('allows limit: "0" in buildTrustline for trustline removal while rejecting invalid limits', () => {
      const removeTx = buildTrustline({
        source,
        sourceSequence: '10',
        assetCode: 'USDC',
        assetIssuer: issuer,
        limit: '0',
        network: 'testnet',
      });
      expect(removeTx.operations).toHaveLength(1);

      for (const badLimit of ['-1', '1e2', 'NaN', 'Infinity', '0.00000001', ' 10 ']) {
        expect(() =>
          buildTrustline({
            source,
            sourceSequence: '10',
            assetCode: 'USDC',
            assetIssuer: issuer,
            limit: badLimit,
            network: 'testnet',
          }),
        ).toThrow(StellarKitError);
      }
    });

    it('enforces amount validation across buildPayment, buildCreateAccount, buildBatchPayment, and buildPathPayment', () => {
      for (const bad of ['0', '-1', '1e2', 'NaN', 'Infinity', '0.00000001', ' 10 ']) {
        expect(() =>
          buildPayment({
            source,
            sourceSequence: '1',
            destination,
            assetCode: 'XLM',
            amount: bad,
            network: 'testnet',
          }),
        ).toThrow(StellarKitError);

        expect(() =>
          buildCreateAccount({
            source,
            sourceSequence: '1',
            destination,
            startingBalance: bad,
            network: 'testnet',
          }),
        ).toThrow(StellarKitError);

        expect(() =>
          buildBatchPayment({
            source,
            sourceSequence: '1',
            assetCode: 'XLM',
            destinations: [{ destination, amount: bad }],
            network: 'testnet',
          }),
        ).toThrow(StellarKitError);

        expect(() =>
          buildPathPayment({
            source,
            sourceSequence: '1',
            sendAssetCode: 'XLM',
            sendMax: bad,
            destination,
            destAssetCode: 'XLM',
            destAmount: '10',
            network: 'testnet',
          }),
        ).toThrow(StellarKitError);

        expect(() =>
          buildPathPayment({
            source,
            sourceSequence: '1',
            sendAssetCode: 'XLM',
            sendMax: '10',
            destination,
            destAssetCode: 'XLM',
            destAmount: bad,
            network: 'testnet',
          }),
        ).toThrow(StellarKitError);
      }
    });
  });
});
