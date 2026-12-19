import { Transaction } from '@stellar/stellar-sdk';
import type { AlbedoIntent } from '@albedo-link/intent';
import { NetworkName, getNetwork } from '../network';
import { mapStellarError } from '../errors';
import { WalletAdapter } from './adapters';

/**
 * Wallet adapter for the Albedo web wallet.
 *
 * @example
 * ```ts
 * import { AlbedoAdapter } from 'astral-loom-kit';
 *
 * const wallet = new AlbedoAdapter();
 * const publicKey = await wallet.connect();
 * console.log(publicKey);
 * ```
 */
export class AlbedoAdapter implements WalletAdapter {
  private async getAlbedo(): Promise<AlbedoIntent> {
    const albedoIntent = await import('@albedo-link/intent');
    return (
      (albedoIntent as unknown as { default: AlbedoIntent }).default ||
      (albedoIntent as unknown as AlbedoIntent)
    );
  }

  /**
   * Connect to Albedo and request the active public key.
   *
   * @returns The connected account public key.
   * @throws {MappedError} A mapped error when the Albedo prompt fails.
   *
   * @example
   * ```ts
   * import { AlbedoAdapter } from 'astral-loom-kit';
   *
   * const wallet = new AlbedoAdapter();
   * const publicKey = await wallet.connect();
   * ```
   */
  async connect(): Promise<string> {
    try {
      const albedo = await this.getAlbedo();
      const response = await albedo.publicKey({});
      return response.pubkey;
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  /**
   * Read the public key without a prompt.
   *
   * Albedo does not provide a silent current-key lookup, so this always
   * returns `null`. Call `connect` instead.
   *
   * @returns Always `null` for Albedo.
   *
   * @example
   * ```ts
   * import { AlbedoAdapter } from 'astral-loom-kit';
   *
   * const wallet = new AlbedoAdapter();
   * console.log(await wallet.getPublicKey()); // null
   * ```
   */
  async getPublicKey(): Promise<string | null> {
    // Albedo does not have a silent "get current key" without a prompt.
    return null;
  }

  /**
   * Ask Albedo to sign a transaction.
   *
   * @param transaction - Transaction to sign.
   * @param network - Network used for the signature.
   * @returns The signed transaction XDR.
   * @throws {MappedError} A mapped error when signing fails.
   *
   * @example
   * ```ts
   * import { AlbedoAdapter } from 'astral-loom-kit';
   *
   * const wallet = new AlbedoAdapter();
   * const signedXdr = await wallet.signTransaction(transaction, 'testnet');
   * ```
   */
  async signTransaction(transaction: Transaction, network: NetworkName): Promise<string> {
    try {
      const albedo = await this.getAlbedo();
      const networkConfig = getNetwork(network);
      const response = await albedo.tx({
        xdr: transaction.toXDR(),
        network: networkConfig.networkPassphrase,
      });
      return response.signed_envelope_xdr;
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  /**
   * Check whether Albedo is available.
   *
   * Albedo is a web wallet, so it is always available in a browser context.
   *
   * @returns Always `true`.
   *
   * @example
   * ```ts
   * import { AlbedoAdapter } from 'astral-loom-kit';
   *
   * const wallet = new AlbedoAdapter();
   * console.log(await wallet.isConnected()); // true
   * ```
   */
  async isConnected(): Promise<boolean> {
    // Albedo is web-based, so it is always "installed" as long as the user has a browser
    return true;
  }
}
