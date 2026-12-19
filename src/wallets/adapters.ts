import { Transaction } from '@stellar/stellar-sdk';
import * as freighterIntent from '@stellar/freighter-api';
const freighter =
  (freighterIntent as unknown as { default: typeof freighterIntent }).default || freighterIntent;
const { isConnected, requestAccess, getAddress, signTransaction } = freighter;
import { NetworkName, getNetwork } from '../network';
import { mapStellarError } from '../errors';

/**
 * Interface for Wallet Adapters.
 * Implement this interface to add support for new wallets (e.g., Albedo, xBull).
 *
 * @example
 * ```ts
 * import type { WalletAdapter } from 'astral-loom-kit';
 *
 * const wallet: WalletAdapter = new MyWalletAdapter();
 * const publicKey = await wallet.connect();
 * ```
 */
export interface WalletAdapter {
  /**
   * Connects to the wallet and returns the public key.
   *
   * @returns The connected account public key.
   */
  connect(): Promise<string>;
  /** Gets the public key if already connected. */
  getPublicKey(): Promise<string | null>;
  /**
   * Signs a transaction.
   *
   * @param transaction - Transaction to sign.
   * @param network - Network used for the signature.
   * @returns The signed transaction XDR.
   */
  signTransaction(transaction: Transaction, network: NetworkName): Promise<string>;
  /** Checks if the wallet is connected. */
  isConnected(): Promise<boolean>;
}

/**
 * Wallet adapter for the Freighter browser wallet.
 *
 * @example
 * ```ts
 * import { FreighterAdapter } from 'astral-loom-kit';
 *
 * const wallet = new FreighterAdapter();
 * const publicKey = await wallet.connect();
 * console.log(publicKey);
 * ```
 */
export class FreighterAdapter implements WalletAdapter {
  /**
   * Connect to Freighter and return the active public key.
   *
   * @returns The connected account public key.
   * @throws {MappedError} A mapped error when Freighter is unavailable or rejects access.
   *
   * @example
   * ```ts
   * import { FreighterAdapter } from 'astral-loom-kit';
   *
   * const wallet = new FreighterAdapter();
   * const publicKey = await wallet.connect();
   * ```
   */
  async connect(): Promise<string> {
    try {
      const connected = await this.isConnected();
      if (!connected) {
        throw new Error('Freighter is not installed or not available.');
      }
      const response = await requestAccess();
      if (response.error) throw new Error(response.error as string);
      return response.address;
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  /**
   * Read the public key if Freighter is already connected.
   *
   * @returns The public key, or `null` when Freighter is unavailable or locked.
   *
   * @example
   * ```ts
   * import { FreighterAdapter } from 'astral-loom-kit';
   *
   * const wallet = new FreighterAdapter();
   * const publicKey = await wallet.getPublicKey();
   * ```
   */
  async getPublicKey(): Promise<string | null> {
    try {
      const connected = await this.isConnected();
      if (!connected) return null;
      const response = await getAddress();
      if (response.error) return null;
      return response.address;
    } catch {
      return null;
    }
  }

  /**
   * Ask Freighter to sign a transaction.
   *
   * @param transaction - Transaction to sign.
   * @param network - Network passphrase to sign with.
   * @returns The signed transaction XDR.
   * @throws {MappedError} A mapped error when signing fails.
   *
   * @example
   * ```ts
   * import { FreighterAdapter } from 'astral-loom-kit';
   *
   * const wallet = new FreighterAdapter();
   * const signedXdr = await wallet.signTransaction(transaction, 'testnet');
   * ```
   */
  async signTransaction(transaction: Transaction, network: NetworkName): Promise<string> {
    try {
      const networkConfig = getNetwork(network);
      const response = await signTransaction(transaction.toXDR(), {
        networkPassphrase: networkConfig.networkPassphrase,
      });
      if (response.error) throw new Error(response.error as string);
      return response.signedTxXdr;
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  /**
   * Check whether Freighter is installed and available.
   *
   * @returns `true` when Freighter reports a connection.
   *
   * @example
   * ```ts
   * import { FreighterAdapter } from 'astral-loom-kit';
   *
   * const wallet = new FreighterAdapter();
   * console.log(await wallet.isConnected());
   * ```
   */
  async isConnected(): Promise<boolean> {
    try {
      const response = await isConnected();
      if (response.error) return false;
      return response.isConnected;
    } catch {
      return false;
    }
  }
}
