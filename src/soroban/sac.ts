import { Asset, StrKey } from '@stellar/stellar-sdk';
import { getNetwork, type CustomNetworkName } from '../network';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';

export interface DeriveSacContractIdParams {
  /** Classic asset code such as `XLM` or `USDC`. */
  assetCode: string;
  /** Issuer public key. Required for non-native assets; set it to treat `XLM` as issued. */
  assetIssuer?: string | undefined;
  /** Network name used to derive the network-specific SAC contract ID. */
  network: CustomNetworkName;
}

/**
 * Derives the deterministic Stellar Asset Contract (SAC) `C...` contract ID
 * for a classic Stellar asset without any network calls.
 */
export function deriveSacContractId(params: DeriveSacContractIdParams): string {
  try {
    if (!params || typeof params.assetCode !== 'string') {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'assetCode must be a non-empty string.',
      );
    }
    const assetCode = params.assetCode.trim();
    if (!assetCode) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'assetCode must be a non-empty string.',
      );
    }

    const rawIssuer = params.assetIssuer;
    let asset: Asset;
    if (rawIssuer !== undefined) {
      const assetIssuer = rawIssuer.trim();
      if (!StrKey.isValidEd25519PublicKey(assetIssuer)) {
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          'assetIssuer must be a valid Stellar Ed25519 public key.',
        );
      }
      if (!/^[a-zA-Z0-9]{1,12}$/.test(assetCode)) {
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          'assetCode must contain 1 to 12 alphanumeric characters.',
        );
      }
      asset = new Asset(assetCode, assetIssuer);
    } else if (assetCode.toUpperCase() === 'XLM' || assetCode.toLowerCase() === 'native') {
      asset = Asset.native();
    } else {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        `Asset issuer is required for non-native asset "${assetCode}".`,
      );
    }

    let passphrase: string;
    try {
      passphrase = getNetwork(params.network).networkPassphrase;
    } catch (error) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        `Unknown network: ${String(params.network)}`,
        error,
      );
    }
    return asset.contractId(passphrase);
  } catch (error) {
    throw mapStellarError(error);
  }
}
