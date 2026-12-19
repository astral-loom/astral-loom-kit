import { describe, expect, it } from 'vitest';
import { Keypair, Networks, StrKey } from '@stellar/stellar-sdk';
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

  it('accepts muxed destinations and defaults memo_type to MEMO_TEXT', () => {
    const muxed = StrKey.encodeMed25519PublicKey(Buffer.alloc(40, 7));
    const uri = createSep7PayUri({ destination: muxed, memo: 'hello' });
    expect(uri.startsWith('web+stellar:pay?')).toBe(true);
    expect(parseSep7Uri(uri)).toEqual({
      operation: 'pay',
      destination: muxed,
      memo: 'hello',
    });
  });

  it('round-trips all optional tx fields and explicit signature parameters', () => {
    const fullTxUri = createSep7TxUri({
      xdr: 'AAAA',
      replace: 'src',
      callback: 'url:https://example.com/cb',
      pubkey: DEST_KP.publicKey(),
      chain: 'test',
      msg: 'hello',
      network_passphrase: Networks.TESTNET,
      origin_domain: 'app.example.com',
      signature: 'sig',
    });
    expect(parseSep7Uri(fullTxUri)).toEqual({
      operation: 'tx',
      xdr: 'AAAA',
      replace: 'src',
      callback: 'url:https://example.com/cb',
      pubkey: DEST_KP.publicKey(),
      chain: 'test',
      msg: 'hello',
      network_passphrase: Networks.TESTNET,
      origin_domain: 'app.example.com',
      signature: 'sig',
    });

    const unsignedWithSig = createSep7PayUri({
      destination: DEST_KP.publicKey(),
      signature: 'raw-sig',
    });
    expect(parseSep7Uri(unsignedWithSig)).toMatchObject({
      operation: 'pay',
      destination: DEST_KP.publicKey(),
      signature: 'raw-sig',
    });

    const minimalTx = createSep7TxUri({ xdr: 'AAAA' });
    expect(parseSep7Uri(minimalTx)).toEqual({ operation: 'tx', xdr: 'AAAA' });
  });

  it('signs pay and tx URIs while letting signerSecret override an explicit signature', () => {
    const overridden = createSep7PayUri({
      destination: DEST_KP.publicKey(),
      signature: 'ignored-signature',
      signerSecret: SIGNER_KP.secret(),
    });
    expect(overridden).not.toContain('ignored-signature');
    expect(verifySep7UriSignature(overridden, SIGNER_KP.publicKey())).toBe(true);

    const signedTx = createSep7TxUri({
      xdr: 'AAAA',
      signature: 'ignored-tx-signature',
      signerSecret: SIGNER_KP.secret(),
    });
    expect(signedTx).not.toContain('ignored-tx-signature');
    expect(verifySep7UriSignature(signedTx, SIGNER_KP.publicKey())).toBe(true);
  });

  it('rejects malformed SEP-0007 inputs across all validators', () => {
    const dest = DEST_KP.publicKey();
    const expectMalformed = (fn: () => unknown) => {
      expect(fn).toThrowError(StellarKitError);
      try {
        fn();
      } catch (err) {
        expect((err as StellarKitError).code).toBe(StellarErrorCode.TRANSACTION_MALFORMED);
      }
    };

    expectMalformed(() => createSep7PayUri({ destination: '' }));
    expectMalformed(() => createSep7PayUri({ destination: 'BAD' }));
    expectMalformed(() => parseSep7Uri('web+stellar:pay'));
    expectMalformed(() => parseSep7Uri('web+stellar:pay?destination=BAD'));
    expectMalformed(() => parseSep7Uri(`web+stellar:pay?destination=${dest}&memo_type=MEMO_TEXT`));
    expectMalformed(() =>
      createSep7PayUri({ destination: dest, asset_issuer: ISSUER_KP.publicKey() }),
    );
    expectMalformed(() =>
      createSep7PayUri({
        destination: dest,
        asset_code: 'TOOLONGASSETCODE',
        asset_issuer: ISSUER_KP.publicKey(),
      }),
    );
    expectMalformed(() =>
      createSep7PayUri({ destination: dest, asset_code: 'USDC', asset_issuer: 'BAD' }),
    );
    expectMalformed(() =>
      createSep7PayUri({ destination: dest, memo: 'x', memo_type: 'BAD' as never }),
    );
    expectMalformed(() => createSep7PayUri({ destination: dest, memo_type: 'MEMO_TEXT' }));
    expectMalformed(() =>
      createSep7PayUri({ destination: dest, memo: 'abc', memo_type: 'MEMO_ID' }),
    );
    expectMalformed(() =>
      createSep7PayUri({
        destination: dest,
        memo: '18446744073709551616',
        memo_type: 'MEMO_ID',
      }),
    );
    expectMalformed(() =>
      createSep7PayUri({ destination: dest, memo: 'short', memo_type: 'MEMO_HASH' }),
    );
    expectMalformed(() => createSep7PayUri({ destination: dest, msg: 'x'.repeat(301) }));
    expectMalformed(() => createSep7PayUri({ destination: dest, callback: 'https://example.com' }));
    expectMalformed(() =>
      createSep7PayUri({ destination: dest, callback: 'url:ftp://example.com/cb' }),
    );
    expectMalformed(() => createSep7PayUri({ destination: dest, callback: 'url:not a url' }));
    expect(() => createSep7PayUri({ destination: dest, signerSecret: 'BAD_SECRET' })).toThrowError(
      StellarKitError,
    );
    expectMalformed(() => createSep7TxUri({ xdr: '' }));
    expectMalformed(() => createSep7TxUri({ xdr: '   ' }));
    expectMalformed(() => createSep7TxUri({ xdr: 'AAAA', pubkey: 'BAD' }));
    expectMalformed(() => parseSep7Uri('web+stellar:tx'));
    expectMalformed(() => parseSep7Uri('web+stellar:tx?xdr=%20'));
    expectMalformed(() => parseSep7Uri('web+stellar:tx?xdr=AAAA&pubkey=BAD'));
    expectMalformed(() => verifySep7UriSignature('not-a-uri', SIGNER_KP.publicKey()));
    expectMalformed(() => verifySep7UriSignature(null as unknown as string, SIGNER_KP.publicKey()));
    expect(() => verifySep7UriSignature('web+stellar:pay?destination=x', 'BAD_KEY')).toThrow(
      StellarKitError,
    );
  });

  it('returns false for missing, malformed, or wrong-length signatures', () => {
    expect(verifySep7UriSignature('web+stellar:tx', SIGNER_KP.publicKey())).toBe(false);
    expect(
      verifySep7UriSignature('web+stellar:pay?&&foo&signature=short', SIGNER_KP.publicKey()),
    ).toBe(false);
    expect(
      verifySep7UriSignature(`web+stellar:pay?signature=${'A'.repeat(88)}`, SIGNER_KP.publicKey()),
    ).toBe(false);
  });
});
