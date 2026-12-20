import { describe, it, expect } from 'vitest';
import { Asset, Keypair, Networks, Transaction } from '@stellar/stellar-sdk';
import { buildPathPaymentStrictSend, calculateSlippageBound } from './helpers';
import { StellarKitError } from '../errors';

const source = Keypair.random().publicKey();
const destination = Keypair.random().publicKey();
const issuer = Keypair.random().publicKey();
const usdc = new Asset('USDC', issuer);
const eurc = new Asset('EURC', issuer);

describe('buildPathPaymentStrictSend', () => {
  it('builds native-to-issued, issued-to-native and issued-to-issued swaps', () => {
    const nativeToIssued = buildPathPaymentStrictSend({
      source,
      sourceSequence: '1',
      sendAssetCode: 'XLM',
      sendAmount: '10',
      destination,
      destAssetCode: 'USDC',
      destAssetIssuer: issuer,
      destMin: '9',
      network: 'testnet',
    });
    expect(nativeToIssued).toBeInstanceOf(Transaction);
    expect(nativeToIssued.networkPassphrase).toBe(Networks.TESTNET);
    expect(nativeToIssued.operations[0]!.type).toBe('pathPaymentStrictSend');

    const issuedToNative = buildPathPaymentStrictSend({
      source,
      sourceSequence: '2',
      sendAssetCode: 'USDC',
      sendAssetIssuer: issuer,
      sendAmount: '10',
      destination,
      destAssetCode: 'XLM',
      destMin: '5',
      network: 'mainnet',
    });
    expect(issuedToNative.operations[0]!.type).toBe('pathPaymentStrictSend');

    const issuedToIssued = buildPathPaymentStrictSend({
      source,
      sourceSequence: '3',
      sendAssetCode: 'USDC',
      sendAssetIssuer: issuer,
      sendAmount: '10',
      destination,
      destAssetCode: 'EURC',
      destAssetIssuer: issuer,
      destMin: '8.5',
      path: [usdc, eurc],
      network: 'futurenet',
    });
    expect(issuedToIssued.operations[0]!.type).toBe('pathPaymentStrictSend');
  });

  it('rejects zero/negative amounts and missing issuers', () => {
    const base = {
      source,
      sourceSequence: '1',
      destination,
      network: 'testnet' as const,
    };
    expect(() =>
      buildPathPaymentStrictSend({
        ...base,
        sendAssetCode: 'XLM',
        sendAmount: '0',
        destAssetCode: 'XLM',
        destMin: '1',
      }),
    ).toThrow(StellarKitError);
    expect(() =>
      buildPathPaymentStrictSend({
        ...base,
        sendAssetCode: 'XLM',
        sendAmount: '1',
        destAssetCode: 'XLM',
        destMin: '-1',
      }),
    ).toThrow(StellarKitError);
    expect(() =>
      buildPathPaymentStrictSend({
        ...base,
        sendAssetCode: 'USDC',
        sendAmount: '1',
        destAssetCode: 'XLM',
        destMin: '1',
      }),
    ).toThrow(StellarKitError);
  });
});

describe('calculateSlippageBound', () => {
  it('calculates exact min and max bounds in stroops', () => {
    expect(calculateSlippageBound('100', 100, 'min')).toBe('99');
    expect(calculateSlippageBound('100', 100, 'max')).toBe('101');
    expect(calculateSlippageBound('1.0000001', 1, 'min')).toBe('0.9999');
    expect(calculateSlippageBound('1.0000001', 1, 'max')).toBe('1.0001002');
    expect(calculateSlippageBound('1', 25, 'min')).toBe('0.9975');
    expect(calculateSlippageBound('1', 25, 'max')).toBe('1.0025');
  });

  it('rejects invalid amounts, bps and modes', () => {
    expect(() => calculateSlippageBound('0', 100, 'min')).toThrow(StellarKitError);
    expect(() => calculateSlippageBound('1', -1, 'min')).toThrow(StellarKitError);
    expect(() => calculateSlippageBound('1', 10000.5, 'max')).toThrow(StellarKitError);
    expect(calculateSlippageBound('1', 10000, 'min')).toBe('0');
  });
});
