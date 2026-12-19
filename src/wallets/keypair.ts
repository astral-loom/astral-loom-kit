import { Keypair, Transaction, TransactionBuilder } from '@stellar/stellar-sdk';
import { CustomNetworkName, getNetwork } from '../network';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors';
import type { WalletAdapter } from './adapters';

/**
 * A `WalletAdapter` backed by a local `Keypair`, for scripts, servers and tests. It holds the
 * secret in memory, so never use it in a browser with a user's key.
 */
export class KeypairAdapter implements WalletAdapter {
  private readonly keypair: Keypair;

  constructor(keypairOrSecret: Keypair | string) {
    try {
      this.keypair =
        typeof keypairOrSecret === 'string' ? Keypair.fromSecret(keypairOrSecret) : keypairOrSecret;
    } catch (error) {
      throw mapStellarError(error);
    }
    if (!this.keypair.canSign()) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'KeypairAdapter needs a keypair with a secret key.',
      );
    }
  }

  async connect(): Promise<string> {
    return this.keypair.publicKey();
  }

  async getPublicKey(): Promise<string | null> {
    return this.keypair.publicKey();
  }

  async isConnected(): Promise<boolean> {
    return true;
  }

  async signTransaction(transaction: Transaction, network: CustomNetworkName): Promise<string> {
    try {
      const { networkPassphrase } = getNetwork(network);
      const copy = TransactionBuilder.fromXDR(
        transaction.toXDR(),
        networkPassphrase,
      ) as Transaction;
      copy.sign(this.keypair);
      return copy.toXDR();
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  /** The base64 SEP-53 signature of `message`. */
  async signMessage(message: string, options: { address?: string } = {}): Promise<string> {
    if (options.address && options.address !== this.keypair.publicKey()) {
      throw new StellarKitError(
        StellarErrorCode.BAD_AUTH,
        `This adapter signs for ${this.keypair.publicKey()}, not ${options.address}.`,
      );
    }
    try {
      return Buffer.from(this.keypair.signMessage(message)).toString('base64');
    } catch (error) {
      throw mapStellarError(error);
    }
  }
}
