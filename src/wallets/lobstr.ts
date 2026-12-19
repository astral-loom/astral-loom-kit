import { Transaction } from '@stellar/stellar-sdk';
import { CustomNetworkName, getNetwork } from '../network';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors';
import { WalletAdapter } from './adapters';
import { SigningGuard, WalletAdapterOptions } from './signing-guard';

type LobstrSignResult = string | { signedXDR?: string; signedTxXdr?: string; xdr?: string };
type LobstrKeyResult = string | { publicKey?: string; address?: string };

interface LobstrSignerApi {
  isConnected?: () => Promise<boolean> | boolean;
  isAllowed?: () => Promise<boolean> | boolean;
  getPublicKey?: () => Promise<LobstrKeyResult>;
  signTransaction?: (
    xdr: string,
    options?: { network?: string; networkPassphrase?: string; accountToSign?: string },
  ) => Promise<LobstrSignResult>;
}

function extractPublicKey(result: LobstrKeyResult | undefined): string | null {
  if (typeof result === 'string') return result || null;
  if (result && typeof result === 'object') {
    const key = result.publicKey || result.address;
    return typeof key === 'string' && key ? key : null;
  }
  return null;
}

function extractSignedXdr(result: LobstrSignResult | undefined): string | null {
  if (typeof result === 'string') return result || null;
  if (!result || typeof result !== 'object') return null;
  const candidate = result.signedXDR || result.signedTxXdr || result.xdr;
  return typeof candidate === 'string' && candidate ? candidate : null;
}

function isMissingLobstrError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const code = (error as { code?: unknown } | null)?.code;
  return (
    code === 'MODULE_NOT_FOUND' ||
    /Cannot find module|Cannot find package|@lobstrco\/signer-extension-api|lobstr.*not installed|lobstr.*not available|no lobstr/i.test(
      message,
    )
  );
}

function mapLobstrError(error: unknown): StellarKitError {
  if (error instanceof StellarKitError) return error;
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (/reject|den(?:y|ied)|declin|cancel/i.test(message)) {
    return new StellarKitError(
      StellarErrorCode.USER_REJECTED,
      message || 'LOBSTR user rejected the request.',
      error,
    );
  }
  if (isMissingLobstrError(error)) {
    return new StellarKitError(
      StellarErrorCode.WALLET_NOT_INSTALLED,
      'LOBSTR Signer Extension is not installed or not available.',
      error,
    );
  }
  return mapStellarError(error);
}

/**
 * Wallet adapter for the LOBSTR Signer Extension.
 *
 * Uses a lazy dynamic import of `@lobstrco/signer-extension-api` so apps that do
 * not use LOBSTR do not need the package installed/bundled.
 */
export class LobstrAdapter implements WalletAdapter {
  private connectedPublicKey: string | null = null;
  private readonly signingGuard: SigningGuard;

  constructor(options: WalletAdapterOptions = {}) {
    this.signingGuard = new SigningGuard(options);
  }

  private async getApi(): Promise<LobstrSignerApi> {
    const injected = (globalThis as unknown as { __lobstrSignerExtensionApi?: LobstrSignerApi })
      .__lobstrSignerExtensionApi;
    if (injected && typeof injected === 'object') return injected;
    try {
      const moduleName = '@lobstrco/signer-extension-api';
      const mod = (await import(/* @vite-ignore */ moduleName)) as unknown as {
        default?: LobstrSignerApi;
        isConnected?: LobstrSignerApi['isConnected'];
        isAllowed?: LobstrSignerApi['isAllowed'];
        getPublicKey?: LobstrSignerApi['getPublicKey'];
        signTransaction?: LobstrSignerApi['signTransaction'];
      };
      const api = (mod.default ?? mod) as LobstrSignerApi;
      if (!api || typeof api !== 'object') {
        throw new Error('LOBSTR Signer Extension API is unavailable.');
      }
      return api;
    } catch (error) {
      if (isMissingLobstrError(error)) {
        throw new StellarKitError(
          StellarErrorCode.WALLET_NOT_INSTALLED,
          'LOBSTR Signer Extension is not installed or not available.',
          error,
        );
      }
      throw mapLobstrError(error);
    }
  }

  async isConnected(): Promise<boolean> {
    try {
      const api = await this.getApi();
      if (typeof api.isConnected === 'function') {
        return Boolean(await api.isConnected());
      }
      if (typeof api.isAllowed === 'function') {
        return Boolean(await api.isAllowed());
      }
      return this.connectedPublicKey !== null;
    } catch {
      return false;
    }
  }

  async connect(): Promise<string> {
    try {
      const api = await this.getApi();
      if (typeof api.getPublicKey !== 'function') {
        throw new StellarKitError(
          StellarErrorCode.WALLET_NOT_INSTALLED,
          'LOBSTR Signer Extension API does not expose getPublicKey().',
        );
      }
      const publicKey = extractPublicKey(await api.getPublicKey());
      if (!publicKey) {
        throw new Error('LOBSTR did not return a public key.');
      }
      this.connectedPublicKey = publicKey;
      return publicKey;
    } catch (error) {
      throw mapLobstrError(error);
    }
  }

  async getPublicKey(): Promise<string | null> {
    try {
      const api = await this.getApi();
      if (typeof api.getPublicKey !== 'function') return this.connectedPublicKey;
      const publicKey = extractPublicKey(await api.getPublicKey());
      if (publicKey) this.connectedPublicKey = publicKey;
      return publicKey ?? this.connectedPublicKey;
    } catch {
      return this.connectedPublicKey;
    }
  }

  async signTransaction(transaction: Transaction, network: CustomNetworkName): Promise<string> {
    let networkConfig;
    try {
      networkConfig = getNetwork(network);
    } catch (error) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        error instanceof Error ? error.message : `Unknown network: ${String(network)}`,
        error,
      );
    }
    try {
      return await this.signingGuard.run(async () => {
        const api = await this.getApi();
        if (typeof api.signTransaction !== 'function') {
          throw new StellarKitError(
            StellarErrorCode.WALLET_NOT_INSTALLED,
            'LOBSTR Signer Extension API does not expose signTransaction().',
          );
        }
        const result = await api.signTransaction(transaction.toXDR(), {
          networkPassphrase: networkConfig.networkPassphrase,
          network,
        });
        const signedXdr = extractSignedXdr(result);
        if (!signedXdr) {
          throw new Error('LOBSTR did not return a signed transaction.');
        }
        return signedXdr;
      });
    } catch (error) {
      throw mapLobstrError(error);
    }
  }

  disconnect(): void {
    this.connectedPublicKey = null;
  }
}
