import {
  FeeBumpTransaction,
  Keypair,
  StrKey,
  Transaction,
  TransactionBuilder,
} from '@stellar/stellar-sdk';
import { CustomNetworkName, getNetwork } from '../network';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors';
import { WalletAdapter } from './adapters';

function invalidSigner(): StellarKitError {
  // The rejected value is deliberately left out: it may be a mistyped secret.
  return new StellarKitError(
    StellarErrorCode.INVALID_INPUT,
    'KeypairAdapter requires a valid Stellar secret seed or a Keypair that can sign.',
  );
}

function disconnected(): StellarKitError {
  return new StellarKitError(
    StellarErrorCode.BAD_AUTH,
    'KeypairAdapter is disconnected and no longer holds a signing key.',
    undefined,
    { suggestedAction: 'Create a new KeypairAdapter to sign again.' },
  );
}

/**
 * Wallet adapter backed by a local `Keypair`, for Node.js automation,
 * server-side signing and deterministic tests.
 *
 * The key is held in a private field, so it does not appear in enumerable
 * properties, `JSON.stringify` or `util.inspect` output. `disconnect()` drops
 * the key for good: create a new adapter to sign again.
 *
 * @example
 * ```ts
 * const adapter = new KeypairAdapter(process.env.STELLAR_SECRET_KEY ?? '');
 * const { signedXdr } = await buildAndSignTransaction({ adapter, network: 'testnet', build });
 * ```
 */
export class KeypairAdapter implements WalletAdapter {
  #keypair: Keypair | null;

  /**
   * @param signer - A `Keypair` holding a secret key, or a secret seed (`S...`).
   * @throws StellarKitError with `INVALID_INPUT` if the signer cannot sign.
   */
  constructor(signer: Keypair | string) {
    if (typeof signer === 'string') {
      if (!StrKey.isValidEd25519SecretSeed(signer)) throw invalidSigner();
      this.#keypair = Keypair.fromSecret(signer);
    } else {
      if (!signer?.canSign?.()) throw invalidSigner();
      this.#keypair = signer;
    }
  }

  async connect(): Promise<string> {
    if (!this.#keypair) throw disconnected();
    return this.#keypair.publicKey();
  }

  async getPublicKey(): Promise<string | null> {
    return this.#keypair?.publicKey() ?? null;
  }

  async isConnected(): Promise<boolean> {
    return this.#keypair !== null;
  }

  /**
   * Signs a copy of the transaction and returns its XDR. The argument is not
   * modified.
   *
   * @throws StellarKitError with `BAD_AUTH` after `disconnect()`, or
   * `INVALID_INPUT` if the transaction was built for a different network.
   */
  async signTransaction(
    transaction: Transaction | FeeBumpTransaction,
    network: CustomNetworkName,
  ): Promise<string> {
    try {
      const keypair = this.#keypair;
      if (!keypair) throw disconnected();
      const { networkPassphrase } = getNetwork(network);
      if (transaction.networkPassphrase !== networkPassphrase) {
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          `Transaction was not built for the "${network}" network.`,
        );
      }
      const copy = TransactionBuilder.fromXDR(transaction.toXDR(), networkPassphrase);
      copy.sign(keypair);
      return copy.toXDR();
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  /** The base64 SEP-53 signature of `message`. */
  async signMessage(message: string, options: { address?: string } = {}): Promise<string> {
    const keypair = this.#keypair;
    if (!keypair) throw disconnected();
    if (options.address && options.address !== keypair.publicKey()) {
      throw new StellarKitError(
        StellarErrorCode.BAD_AUTH,
        `This adapter signs for ${keypair.publicKey()}, not ${options.address}.`,
      );
    }
    try {
      return Buffer.from(keypair.signMessage(message)).toString('base64');
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  disconnect(): void {
    this.#keypair = null;
  }

  /** Log-safe representation containing only public data. */
  toJSON(): { type: 'KeypairAdapter'; publicKey: string | null } {
    return { type: 'KeypairAdapter', publicKey: this.#keypair?.publicKey() ?? null };
  }

  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return `KeypairAdapter { publicKey: ${this.#keypair?.publicKey() ?? 'null'} }`;
  }
}
