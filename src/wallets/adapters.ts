import { Transaction } from '@stellar/stellar-sdk';
import { NetworkName, getNetwork } from '../network';
import { mapStellarError } from '../errors';
import { SigningGuard, WalletAdapterOptions } from './signing-guard';

/**
 * Interface for Wallet Adapters.
 * Implement this interface to add support for new wallets (e.g., Freighter, Albedo, xBull).
 */
export interface WalletAdapter {
  /** Connects to the wallet and returns the public key */
  connect(): Promise<string>;
  /** Gets the public key if already connected */
  getPublicKey(): Promise<string | null>;
  /** Signs a transaction */
  signTransaction(transaction: Transaction, network: NetworkName): Promise<string>;
  /** Checks if the wallet is available/connected */
  isConnected(): Promise<boolean>;
  /** Optional hook to report the wallet's currently selected network passphrase or name */
  getNetwork?(): Promise<string | null>;
  /** Optional hook to clear local adapter session state */
  disconnect?(): Promise<void> | void;
}

type FreighterError = string | { code?: number; message?: string };

interface FreighterNetworkResponse {
  network?: string;
  networkPassphrase?: string;
  error?: FreighterError;
}

interface FreighterModule {
  isConnected: () => Promise<{ isConnected: boolean; error?: FreighterError }>;
  isAllowed?: () => Promise<{ isAllowed: boolean; error?: FreighterError }>;
  requestAccess: () => Promise<{ address: string; error?: FreighterError }>;
  getAddress: () => Promise<{ address: string; error?: FreighterError }>;
  getNetwork?: () => Promise<FreighterNetworkResponse>;
  getNetworkDetails?: () => Promise<FreighterNetworkResponse>;
  signTransaction: (
    xdr: string,
    opts?: { networkPassphrase?: string; address?: string },
  ) => Promise<{ signedTxXdr: string; signerAddress?: string; error?: FreighterError }>;
}

function extractFreighterError(error: FreighterError): string {
  if (typeof error === 'string') {
    return error;
  }
  if (error && typeof error.message === 'string' && error.message) {
    return error.message;
  }
  return 'Freighter wallet request failed.';
}

export class FreighterAdapter implements WalletAdapter {
  private readonly signingGuard: SigningGuard;

  constructor(options: WalletAdapterOptions = {}) {
    this.signingGuard = new SigningGuard(options);
  }

  private async getFreighter(): Promise<FreighterModule> {
    const mod = await import('@stellar/freighter-api');
    return ((mod as unknown as { default?: FreighterModule }).default ||
      (mod as unknown as FreighterModule)) as FreighterModule;
  }

  async connect(): Promise<string> {
    try {
      const connected = await this.isConnected();
      if (!connected) {
        throw new Error('Freighter is not installed or not available.');
      }
      const freighter = await this.getFreighter();
      const response = await freighter.requestAccess();
      if (response.error) {
        throw new Error(extractFreighterError(response.error));
      }
      if (!response.address) {
        throw new Error('Freighter did not return a public key.');
      }
      return response.address;
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  async getPublicKey(): Promise<string | null> {
    try {
      const connected = await this.isConnected();
      if (!connected) return null;
      const freighter = await this.getFreighter();
      const response = await freighter.getAddress();
      if (response.error || !response.address) return null;
      return response.address;
    } catch {
      return null;
    }
  }

  async signTransaction(transaction: Transaction, network: NetworkName): Promise<string> {
    try {
      const networkConfig = getNetwork(network);
      return await this.signingGuard.run(async () => {
        const freighter = await this.getFreighter();
        const response = await freighter.signTransaction(transaction.toXDR(), {
          networkPassphrase: networkConfig.networkPassphrase,
        });
        if (response.error) {
          throw new Error(extractFreighterError(response.error));
        }
        return response.signedTxXdr;
      });
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  async isConnected(): Promise<boolean> {
    try {
      const freighter = await this.getFreighter();
      const response = await freighter.isConnected();
      if (response.error) return false;
      return Boolean(response.isConnected);
    } catch {
      return false;
    }
  }

  async getNetwork(): Promise<string | null> {
    try {
      const freighter = await this.getFreighter();
      const getNetwork = freighter.getNetwork ?? freighter.getNetworkDetails;
      if (typeof getNetwork !== 'function') return null;
      const response = await getNetwork.call(freighter);
      if (response.error) {
        throw new Error(extractFreighterError(response.error));
      }
      return response.networkPassphrase || response.network || null;
    } catch (error) {
      throw mapStellarError(error);
    }
  }
}
