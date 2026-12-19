import { Asset, type Horizon } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError } from '../errors/mapper';
import { switchNetwork, type NetworkName } from '../network/config';

/** Maximum page size Horizon accepts on collection endpoints. */
export const HORIZON_MAX_LIMIT = 200;

/**
 * Returns the caller-supplied Horizon server, or builds one for `network`
 * (optionally overriding its URL).
 */
export function resolveHorizonServer(
  network: NetworkName,
  server?: Horizon.Server,
  horizonUrl?: string,
): Horizon.Server {
  return server ?? switchNetwork(network, horizonUrl);
}

/** Returns `true` when a Horizon request failed with HTTP 404. */
export function isHorizonNotFound(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) {
    return false;
  }
  const record = err as {
    response?: { status?: number; data?: { status?: number } };
    status?: number;
  };
  return (
    record.response?.status === 404 ||
    record.response?.data?.status === 404 ||
    record.status === 404
  );
}

/** Throws `INVALID_INPUT` unless `limit` is an integer between 1 and 200. */
export function assertValidLimit(limit: number): void {
  if (!Number.isInteger(limit) || limit < 1 || limit > HORIZON_MAX_LIMIT) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `limit must be an integer between 1 and ${HORIZON_MAX_LIMIT} (received ${String(limit)}).`,
    );
  }
}

/**
 * Formats Horizon `asset_type` / `asset_code` / `asset_issuer` fields into the
 * canonical `native` or `CODE:ISSUER` string Horizon itself uses for assets.
 */
export function formatHorizonAsset(
  assetType: string | undefined,
  assetCode?: string,
  assetIssuer?: string,
): string | null {
  if (assetType === 'native') {
    return 'native';
  }
  if (assetCode && assetIssuer) {
    return `${assetCode}:${assetIssuer}`;
  }
  return null;
}

/** Converts Horizon asset fields into a Stellar SDK `Asset`. */
export function toSdkAsset(assetType: string, assetCode?: string, assetIssuer?: string): Asset {
  if (assetType === 'native') {
    return Asset.native();
  }
  if (!assetCode || !assetIssuer) {
    throw new StellarKitError(
      StellarErrorCode.UNKNOWN_ERROR,
      `Horizon returned an incomplete asset (type ${assetType}).`,
    );
  }
  return new Asset(assetCode, assetIssuer);
}

/** Throws `INVALID_INPUT` unless `value` is a Stellar SDK `Asset`. */
export function assertAsset(value: unknown, fieldName: string): Asset {
  if (!(value instanceof Asset)) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `${fieldName} must be a Stellar SDK Asset instance.`,
    );
  }
  return value;
}
