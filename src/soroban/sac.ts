import { Address, Asset, StrKey, Transaction, nativeToScVal, rpc } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { getNetwork, type CustomNetworkName } from '../network';
import { buildInvokeContractTx, readContract } from './helpers';

export interface SacClientContractIdConfig {
  /** Stellar Asset Contract ID (C...). */
  contractId: string;
  network: CustomNetworkName;
  server?: rpc.Server;
}

export interface SacClientAssetConfig {
  /** Asset code, for example `XLM`, `USDC`, or `EURC`. Use `XLM` without issuer for native. */
  assetCode: string;
  /** Asset issuer (G...). Omit for native XLM. */
  assetIssuer?: string;
  network: CustomNetworkName;
  server?: rpc.Server;
}

export type SacClientConfig = SacClientContractIdConfig | SacClientAssetConfig;

export interface SacReadOptions {
  server?: rpc.Server;
}

export interface SacPrepareBaseParams {
  /** Sequence number of the source account. */
  sourceSequence: string;
  /** Optional source account override. Defaults to the `from` address. */
  source?: string;
  /** Optional transaction fee in stroops. */
  fee?: string;
  /** Optional timeout in seconds. */
  timeout?: number;
}

export interface SacAmountParams {
  /** Amount as base units (`bigint`/integer string/number), or a decimal string when `decimals` is set. */
  amount: bigint | string | number;
  /** Optional decimals used to scale a decimal amount string into base units. */
  decimals?: number;
}

export interface SacPrepareTransferParams extends SacPrepareBaseParams, SacAmountParams {
  from: string;
  to: string;
}

export interface SacPrepareApproveParams extends SacPrepareBaseParams, SacAmountParams {
  from: string;
  spender: string;
  expirationLedger: number;
}

export interface SacPrepareBurnParams extends SacPrepareBaseParams, SacAmountParams {
  from: string;
}

function parseScaledAmount(amount: bigint | string | number, decimals?: number): bigint {
  if (typeof amount === 'bigint') {
    if (decimals !== undefined) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Do not pass decimals when amount is already a bigint.',
      );
    }
    return amount;
  }
  if (typeof amount === 'number') {
    if (!Number.isFinite(amount)) {
      throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'Amount must be a finite number.');
    }
    if (decimals !== undefined) {
      return parseScaledAmount(String(amount), decimals);
    }
    if (!Number.isInteger(amount)) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Non-integer amount requires decimals scaling.',
      );
    }
    return BigInt(amount);
  }
  const trimmed = amount.trim();
  if (!trimmed) {
    throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'Amount must not be empty.');
  }
  if (decimals !== undefined) {
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 38) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'decimals must be an integer between 0 and 38.',
      );
    }
    const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(trimmed);
    if (!match) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        `Invalid decimal amount: ${amount}`,
      );
    }
    const sign = match[1] === '-' ? -1n : 1n;
    const whole = match[2] ?? '0';
    const fraction = match[3] ?? '';
    if (fraction.length > decimals) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        `Amount ${amount} has more than ${decimals} decimal places.`,
      );
    }
    const scaledFraction = fraction.padEnd(decimals, '0');
    const base =
      BigInt(whole) * 10n ** BigInt(decimals) + (scaledFraction ? BigInt(scaledFraction) : 0n);
    return sign * base;
  }
  if (!/^-?\d+$/.test(trimmed)) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `Invalid integer amount: ${amount}. Pass decimals to scale a decimal amount.`,
    );
  }
  return BigInt(trimmed);
}

function addressScVal(address: string, label: string): ReturnType<Address['toScVal']> {
  if (
    typeof address !== 'string' ||
    (!StrKey.isValidEd25519PublicKey(address) && !StrKey.isValidContract(address))
  ) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `Invalid ${label} address: ${String(address)}`,
    );
  }
  return new Address(address).toScVal();
}

function requireI128(amount: bigint): ReturnType<Address['toScVal']> {
  return nativeToScVal(amount, { type: 'i128' });
}

const METHODS = {
  name: 'name',
  symbol: 'symbol',
  decimals: 'decimals',
  balance: 'balance',
  allowance: 'allowance',
  authorized: 'authorized',
  transfer: 'transfer',
  approve: 'approve',
  burn: 'burn',
} as const;

/**
 * Typed helper for interacting with a Stellar Asset Contract (SAC).
 * Supports native XLM and issued assets, plus direct contract IDs.
 */
export class SacClient {
  public readonly contractId: string;
  public readonly network: CustomNetworkName;
  private readonly server?: rpc.Server;

  constructor(config: SacClientConfig) {
    try {
      if (!config || typeof config !== 'object') {
        throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'SacClient config is required.');
      }
      const networkConfig = getNetwork(config.network);
      let contractId: string;
      if ('contractId' in config && config.contractId) {
        if (!StrKey.isValidContract(config.contractId)) {
          throw new StellarKitError(
            StellarErrorCode.INVALID_INPUT,
            `Invalid SAC contract ID: ${config.contractId}`,
          );
        }
        contractId = config.contractId;
      } else if ('assetCode' in config && config.assetCode) {
        const code = config.assetCode.trim().toUpperCase();
        if (code === 'XLM') {
          if (config.assetIssuer) {
            throw new StellarKitError(
              StellarErrorCode.INVALID_INPUT,
              'Native XLM must not have an asset issuer.',
            );
          }
          contractId = Asset.native().contractId(networkConfig.networkPassphrase);
        } else {
          if (!config.assetIssuer || !StrKey.isValidEd25519PublicKey(config.assetIssuer)) {
            throw new StellarKitError(
              StellarErrorCode.INVALID_INPUT,
              `A valid asset issuer is required for asset ${code}.`,
            );
          }
          const asset = new Asset(code, config.assetIssuer);
          contractId = asset.contractId(networkConfig.networkPassphrase);
        }
      } else {
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          'SacClient requires either contractId or assetCode.',
        );
      }
      this.contractId = contractId;
      this.network = config.network;
      if (config.server) {
        this.server = config.server;
      }
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  private read<T>(method: string, args: ReturnType<Address['toScVal']>[] = []): Promise<T> {
    const params: Parameters<typeof readContract>[0] = {
      contractId: this.contractId,
      method,
      args,
      network: this.network,
    };
    if (this.server) {
      params.server = this.server;
    }
    return readContract<T>(params);
  }

  /** Returns the asset name. */
  public async name(): Promise<string> {
    try {
      return String(await this.read<string>(METHODS.name));
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  /** Returns the asset symbol. */
  public async symbol(): Promise<string> {
    try {
      return String(await this.read<string>(METHODS.symbol));
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  /** Returns the asset decimal precision. */
  public async decimals(): Promise<number> {
    try {
      return Number(await this.read<number>(METHODS.decimals));
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  /** Returns the token balance for an address as `bigint` base units. */
  public async balance(address: string): Promise<bigint> {
    try {
      const result = await this.read<unknown>(METHODS.balance, [addressScVal(address, 'account')]);
      return BigInt(result as bigint | string | number);
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  /** Returns the allowance for `spender` from `from` as `bigint` base units. */
  public async allowance(from: string, spender: string): Promise<bigint> {
    try {
      const result = await this.read<unknown>(METHODS.allowance, [
        addressScVal(from, 'owner'),
        addressScVal(spender, 'spender'),
      ]);
      return BigInt(result as bigint | string | number);
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  /** Returns whether an address is authorized for this asset. */
  public async authorized(address: string): Promise<boolean> {
    try {
      const result = await this.read<unknown>(METHODS.authorized, [
        addressScVal(address, 'account'),
      ]);
      return Boolean(result);
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  private buildTx(
    method: string,
    args: ReturnType<Address['toScVal']>[],
    params: SacPrepareBaseParams,
    defaultSource: string,
  ): Transaction {
    const txParams: Parameters<typeof buildInvokeContractTx>[0] = {
      contractId: this.contractId,
      method,
      args,
      source: params.source ?? defaultSource,
      sourceSequence: params.sourceSequence,
      network: this.network,
    };
    if (params.fee !== undefined) txParams.fee = params.fee;
    if (params.timeout !== undefined) txParams.timeout = params.timeout;
    return buildInvokeContractTx(txParams);
  }

  /** Prepares an unsigned SAC `transfer(from, to, amount)` transaction. */
  public prepareTransfer(params: SacPrepareTransferParams): Transaction {
    try {
      const amount = parseScaledAmount(params.amount, params.decimals);
      const args = [
        addressScVal(params.from, 'from'),
        addressScVal(params.to, 'to'),
        requireI128(amount),
      ];
      return this.buildTx(METHODS.transfer, args, params, params.from);
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  /** Prepares an unsigned SAC `approve(from, spender, amount, expiration_ledger)` transaction. */
  public prepareApprove(params: SacPrepareApproveParams): Transaction {
    try {
      const amount = parseScaledAmount(params.amount, params.decimals);
      if (!Number.isInteger(params.expirationLedger) || params.expirationLedger < 0) {
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          'expirationLedger must be a non-negative integer.',
        );
      }
      const args = [
        addressScVal(params.from, 'from'),
        addressScVal(params.spender, 'spender'),
        requireI128(amount),
        nativeToScVal(params.expirationLedger, { type: 'u32' }),
      ];
      return this.buildTx(METHODS.approve, args, params, params.from);
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  /** Prepares an unsigned SAC `burn(from, amount)` transaction. */
  public prepareBurn(params: SacPrepareBurnParams): Transaction {
    try {
      const amount = parseScaledAmount(params.amount, params.decimals);
      const args = [addressScVal(params.from, 'from'), requireI128(amount)];
      return this.buildTx(METHODS.burn, args, params, params.from);
    } catch (error) {
      throw mapStellarError(error);
    }
  }
}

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
