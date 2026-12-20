import { describe, expect, it } from 'vitest';
import { Asset, Keypair, StrKey } from '@stellar/stellar-sdk';
import { deriveSacContractId } from './sac';
import { StellarErrorCode, StellarKitError } from '../errors';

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
