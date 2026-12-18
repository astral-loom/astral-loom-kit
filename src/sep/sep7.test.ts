import { describe, expect, it } from 'vitest';
import { Keypair, Networks } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError } from '../errors';
import { createSep7PayUri, createSep7TxUri, parseSep7Uri, verifySep7UriSignature } from './sep7';

const DEST_KP = Keypair.random();
const ISSUER_KP = Keypair.random();
const SIGNER_KP = Keypair.random();

describe('SEP-0007 helpers', () => {
  it('round-trips a web+stellar:pay URI with non-native asset, memo, and metadata', () => {
    const uri = createSep7PayUri({
      destination: DEST_KP.publicKey(),
      amount: '125.5000000',
      asset_code: 'USDC',
      asset_issuer: ISSUER_KP.publicKey(),
      memo: 'Invoice #42',
      memo_type: 'MEMO_TEXT',
      msg: 'Payment for order 42',
      origin_domain: 'shop.example.com',
      network_passphrase: Networks.TESTNET,
      callback: 'url:https://shop.example.com/callback',
    });

    expect(uri.startsWith('web+stellar:pay?')).toBe(true);

    const parsed = parseSep7Uri(uri);
    expect(parsed).toEqual({
      operation: 'pay',
      destination: DEST_KP.publicKey(),
      amount: '125.5000000',
      asset_code: 'USDC',
      asset_issuer: ISSUER_KP.publicKey(),
      memo: 'Invoice #42',
      memo_type: 'MEMO_TEXT',
      msg: 'Payment for order 42',
      origin_domain: 'shop.example.com',
      network_passphrase: Networks.TESTNET,
      callback: 'url:https://shop.example.com/callback',
    });
  });

  it('round-trips a web+stellar:tx URI', () => {
    const sampleXdr = 'AAAAAgAAAABexampleXdrPayload==';
    const uri = createSep7TxUri({
      xdr: sampleXdr,
      pubkey: DEST_KP.publicKey(),
      replace: 'sourceAccount:X',
      msg: 'Sign contract call',
      origin_domain: 'dapp.example.com',
      network_passphrase: Networks.PUBLIC,
    });

    expect(uri.startsWith('web+stellar:tx?')).toBe(true);

    const parsed = parseSep7Uri(uri);
    expect(parsed).toEqual({
      operation: 'tx',
      xdr: sampleXdr,
      pubkey: DEST_KP.publicKey(),
      replace: 'sourceAccount:X',
      msg: 'Sign contract call',
      origin_domain: 'dapp.example.com',
      network_passphrase: Networks.PUBLIC,
    });
  });

  it('verifies valid SEP-0007 Ed25519 signatures and rejects tampered query parameters', () => {
    const signedUri = createSep7PayUri({
      destination: DEST_KP.publicKey(),
      amount: '10.5',
      origin_domain: 'wallet.example.com',
      signerSecret: SIGNER_KP.secret(),
    });

    expect(verifySep7UriSignature(signedUri, SIGNER_KP.publicKey())).toBe(true);

    // Wrong signing public key must fail
    expect(verifySep7UriSignature(signedUri, DEST_KP.publicKey())).toBe(false);

    // Tampering with amount must invalidate signature
    const tampered = signedUri.replace('amount=10.5', 'amount=999.9');
    expect(verifySep7UriSignature(tampered, SIGNER_KP.publicKey())).toBe(false);

    // Unsigned URI returns false
    const unsigned = createSep7PayUri({ destination: DEST_KP.publicKey(), amount: '5' });
    expect(verifySep7UriSignature(unsigned, SIGNER_KP.publicKey())).toBe(false);
  });

  it('validates MEMO_ID, MEMO_HASH, and MEMO_RETURN formats', () => {
    const idUri = createSep7PayUri({
      destination: DEST_KP.publicKey(),
      memo: '18446744073709551615',
      memo_type: 'MEMO_ID',
    });
    expect(parseSep7Uri(idUri)).toMatchObject({
      memo: '18446744073709551615',
      memo_type: 'MEMO_ID',
    });

    const hex32 = 'a'.repeat(64);
    const hashUri = createSep7PayUri({
      destination: DEST_KP.publicKey(),
      memo: hex32,
      memo_type: 'MEMO_HASH',
    });
    expect(parseSep7Uri(hashUri)).toMatchObject({
      memo: hex32,
      memo_type: 'MEMO_HASH',
    });

    const b64_32 = Buffer.alloc(32, 7).toString('base64');
    const returnUri = createSep7PayUri({
      destination: DEST_KP.publicKey(),
      memo: b64_32,
      memo_type: 'MEMO_RETURN',
    });
    expect(parseSep7Uri(returnUri)).toMatchObject({
      memo: b64_32,
      memo_type: 'MEMO_RETURN',
    });
  });

  it('throws StellarKitError on invalid scheme, missing issuer, oversized memo, or invalid amount', () => {
    const expectMalformed = (fn: () => unknown) => {
      expect(fn).toThrow(StellarKitError);
      try {
        fn();
      } catch (err) {
        expect((err as StellarKitError).code).toBe(StellarErrorCode.TRANSACTION_MALFORMED);
      }
    };

    // Invalid scheme
    expectMalformed(() => parseSep7Uri('https://stellar.org/pay?destination=G123'));

    // Unsupported operation
    expectMalformed(() => parseSep7Uri(`web+stellar:swap?destination=${DEST_KP.publicKey()}`));

    // Missing issuer for non-native asset
    expectMalformed(() =>
      createSep7PayUri({
        destination: DEST_KP.publicKey(),
        asset_code: 'USDC',
      }),
    );

    // Oversized MEMO_TEXT (>28 UTF-8 bytes, including multi-byte emoji)
    expectMalformed(() =>
      createSep7PayUri({
        destination: DEST_KP.publicKey(),
        memo: '🚀'.repeat(8), // 32 UTF-8 bytes
        memo_type: 'MEMO_TEXT',
      }),
    );

    // Invalid amount (>7 decimals or <=0)
    expectMalformed(() =>
      createSep7PayUri({ destination: DEST_KP.publicKey(), amount: '1.12345678' }),
    );
    expectMalformed(() => createSep7PayUri({ destination: DEST_KP.publicKey(), amount: '0' }));
    expectMalformed(() => createSep7PayUri({ destination: DEST_KP.publicKey(), amount: '-5' }));

    // Invalid signing public key in verifySep7UriSignature
    expect(() =>
      verifySep7UriSignature(`web+stellar:pay?destination=${DEST_KP.publicKey()}`, 'BAD_KEY'),
    ).toThrow(StellarKitError);
  });
});
