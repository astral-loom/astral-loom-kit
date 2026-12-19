import {
  Asset,
  LiquidityPoolAsset,
  LiquidityPoolId,
  Operation,
  StrKey,
  xdr,
  type Transaction,
} from '@stellar/stellar-sdk';
import { mapStellarError } from '../errors';
import { assertValidPublicKey } from '../utils/validators';
import { MAX_OPERATIONS_PER_TX, type CommonTxParams } from './helpers';
import {
  buildOperations,
  claimableBalanceId,
  classicAmount,
  creditAsset,
  hexId,
  invalid,
} from './operation-utils';

export interface BuildSponsoredTransactionParams extends Omit<
  CommonTxParams,
  'source' | 'sourceSequence'
> {
  sponsor: string;
  sponsoredAccount: string;
  sponsorSequence: string;
  operations: readonly xdr.Operation[];
}

/** Unsourced inner operations default to the sponsored account; explicit sources are preserved. */
export function buildSponsoredTransaction(params: BuildSponsoredTransactionParams): Transaction {
  try {
    const sponsor = assertValidPublicKey(params.sponsor, 'sponsor');
    const sponsoredAccount = assertValidPublicKey(params.sponsoredAccount, 'sponsoredAccount');
    if (sponsor === sponsoredAccount) invalid('Sponsor and sponsored account must be different.');
    if (
      !Array.isArray(params.operations) ||
      params.operations.length === 0 ||
      params.operations.length > MAX_OPERATIONS_PER_TX - 2
    )
      invalid('Sponsorship requires from 1 to 98 inner operations.');
    const defaultSource = xdr.MuxedAccount.keyTypeEd25519(
      StrKey.decodeEd25519PublicKey(sponsoredAccount),
    );
    const operations = params.operations.map((operation) => {
      if (!(operation instanceof xdr.Operation))
        invalid('Inner operations must be SDK XDR operations.');
      if (
        operation.body.type === 'beginSponsoringFutureReserves' ||
        operation.body.type === 'endSponsoringFutureReserves'
      )
        invalid('Inner operations must not contain sponsorship wrappers.');
      return new xdr.Operation({
        sourceAccount: operation.sourceAccount ?? defaultSource,
        body: operation.body,
      });
    });
    return buildOperations({ ...params, source: sponsor, sourceSequence: params.sponsorSequence }, [
      Operation.beginSponsoringFutureReserves({ sponsoredId: sponsoredAccount, source: sponsor }),
      ...operations,
      Operation.endSponsoringFutureReserves({ source: sponsoredAccount }),
    ]);
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface BuildSponsoredCreateAccountParams extends Omit<
  BuildSponsoredTransactionParams,
  'operations'
> {
  startingBalance: string;
}

/** The sponsor funds the new account; zero is valid when sponsorship covers its reserve. */
export function buildSponsoredCreateAccount(
  params: BuildSponsoredCreateAccountParams,
): Transaction {
  try {
    return buildSponsoredTransaction({
      ...params,
      operations: [
        Operation.createAccount({
          destination: assertValidPublicKey(params.sponsoredAccount, 'sponsoredAccount'),
          startingBalance: classicAmount(params.startingBalance, 'startingBalance', true),
          source: assertValidPublicKey(params.sponsor, 'sponsor'),
        }),
      ],
    });
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface BuildSponsoredTrustlineParams extends Omit<
  BuildSponsoredTransactionParams,
  'operations'
> {
  asset: Asset | LiquidityPoolAsset;
  limit?: string;
}

export function buildSponsoredTrustline(params: BuildSponsoredTrustlineParams): Transaction {
  try {
    if (!(params.asset instanceof LiquidityPoolAsset)) creditAsset(params.asset);
    return buildSponsoredTransaction({
      ...params,
      operations: [
        Operation.changeTrust({
          asset: params.asset,
          ...(params.limit !== undefined ? { limit: params.limit } : {}),
          source: assertValidPublicKey(params.sponsoredAccount, 'sponsoredAccount'),
        }),
      ],
    });
  } catch (error) {
    throw mapStellarError(error);
  }
}

export type SponsorshipSigner =
  | {
      ed25519PublicKey: string;
      preAuthTx?: never;
      sha256Hash?: never;
      ed25519SignedPayload?: never;
    }
  | {
      preAuthTx: string | Uint8Array;
      ed25519PublicKey?: never;
      sha256Hash?: never;
      ed25519SignedPayload?: never;
    }
  | {
      sha256Hash: string | Uint8Array;
      ed25519PublicKey?: never;
      preAuthTx?: never;
      ed25519SignedPayload?: never;
    }
  | {
      ed25519SignedPayload: string;
      ed25519PublicKey?: never;
      preAuthTx?: never;
      sha256Hash?: never;
    };

export type RevokeSponsorshipTarget =
  | { type: 'account'; account: string }
  | { type: 'trustline'; account: string; asset: Asset | LiquidityPoolId }
  | { type: 'offer'; seller: string; offerId: string }
  | { type: 'data'; account: string; name: string }
  | { type: 'claimableBalance'; balanceId: string }
  | { type: 'liquidityPool'; liquidityPoolId: string }
  | { type: 'signer'; account: string; signer: SponsorshipSigner };

export interface BuildRevokeSponsorshipParams extends CommonTxParams {
  target: RevokeSponsorshipTarget;
}

function signerTarget(signer: SponsorshipSigner): SponsorshipSigner {
  if (!signer || Object.values(signer).filter((value) => value !== undefined).length !== 1)
    invalid('Exactly one signer key must be supplied.');
  if (signer.ed25519PublicKey !== undefined)
    assertValidPublicKey(signer.ed25519PublicKey, 'signer');
  else if (signer.ed25519SignedPayload !== undefined) {
    if (!StrKey.isValidSignedPayload(signer.ed25519SignedPayload))
      invalid('Invalid signed payload signer.');
  } else {
    const hash = signer.preAuthTx ?? signer.sha256Hash;
    if (typeof hash === 'string') hexId(hash, 32, 'signer hash');
    else if (!(hash instanceof Uint8Array) || hash.byteLength !== 32)
      invalid('Signer hash must be 32 bytes.');
  }
  return signer;
}

/** Build a revocation for a ledger entry or signer; does not submit or sign. */
export function buildRevokeSponsorship(params: BuildRevokeSponsorshipParams): Transaction {
  try {
    const t = params.target;
    const source = assertValidPublicKey(params.source, 'source');
    let operation: xdr.Operation;
    switch (t.type) {
      case 'account':
        operation = Operation.revokeAccountSponsorship({
          account: assertValidPublicKey(t.account, 'account'),
          source,
        });
        break;
      case 'trustline':
        if (!(t.asset instanceof LiquidityPoolId)) creditAsset(t.asset);
        operation = Operation.revokeTrustlineSponsorship({
          account: assertValidPublicKey(t.account, 'account'),
          asset: t.asset,
          source,
        });
        break;
      case 'offer':
        if (
          typeof t.offerId !== 'string' ||
          !/^\d+$/.test(t.offerId) ||
          BigInt(t.offerId) === 0n ||
          BigInt(t.offerId) > (1n << 63n) - 1n
        )
          invalid('offerId must be a positive int64 decimal string.');
        operation = Operation.revokeOfferSponsorship({
          seller: assertValidPublicKey(t.seller, 'seller'),
          offerId: t.offerId,
          source,
        });
        break;
      case 'data':
        if (
          typeof t.name !== 'string' ||
          t.name.length === 0 ||
          new TextEncoder().encode(t.name).byteLength > 64
        )
          invalid('Data name must contain from 1 to 64 UTF-8 bytes.');
        operation = Operation.revokeDataSponsorship({
          account: assertValidPublicKey(t.account, 'account'),
          name: t.name,
          source,
        });
        break;
      case 'claimableBalance':
        operation = Operation.revokeClaimableBalanceSponsorship({
          balanceId: claimableBalanceId(t.balanceId),
          source,
        });
        break;
      case 'liquidityPool':
        operation = Operation.revokeLiquidityPoolSponsorship({
          liquidityPoolId: hexId(t.liquidityPoolId, 32, 'liquidityPoolId'),
          source,
        });
        break;
      case 'signer':
        operation = Operation.revokeSignerSponsorship({
          account: assertValidPublicKey(t.account, 'account'),
          signer: signerTarget(t.signer),
          source,
        });
        break;
      default:
        invalid('Unsupported sponsorship target.');
    }
    return buildOperations(params, [operation]);
  } catch (error) {
    throw mapStellarError(error);
  }
}
