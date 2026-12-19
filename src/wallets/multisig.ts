import {
  FeeBumpTransaction,
  Keypair,
  StrKey,
  Transaction,
  TransactionBuilder,
  xdr,
} from '@stellar/stellar-sdk';
import { CustomNetworkName, getNetwork } from '../network';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors';
import type { WalletAdapter } from './adapters';

/** A signer of the account and its weight, as Horizon lists them (0 to 255). */
export interface MultiSigSigner {
  key: string;
  weight: number;
}

export interface MultiSigCoordinatorOptions {
  /** The transaction to collect signatures for, or its base64 envelope XDR. */
  transaction: Transaction | string;
  network: CustomNetworkName;
  /**
   * The account's signers and weights. Without them, the candidates are the transaction and
   * operation source accounts plus any adapter that signs, each at weight 1.
   */
  signers?: MultiSigSigner[];
  /** Weight the collected signatures must reach. Defaults to 1. */
  requiredThreshold?: number;
}

/** Bytes inside an SDK 17 XDR wrapper (`SignatureHint`, `Signature`), or the bytes themselves. */
function bytesOf(value: Uint8Array | { value: Uint8Array }): Buffer {
  return Buffer.from(value instanceof Uint8Array ? value : value.value);
}

function invalidInput(message: string): StellarKitError {
  return new StellarKitError(StellarErrorCode.INVALID_INPUT, message);
}

/**
 * Collects co-signatures for one transaction from several parties, checks each against the exact
 * transaction hash and the account's signers, and tells you when the weight reaches the threshold.
 * Every signature is verified with its signer's public key before it is kept; an envelope with a
 * wrong hash, a forged signature or a key that is not a signer is refused whole, with
 * `StellarKitError` (`BAD_AUTH`), and leaves the collected set unchanged.
 */
export class MultiSigCoordinator {
  private readonly transaction: Transaction;
  private readonly network: CustomNetworkName;
  private readonly networkPassphrase: string;
  private readonly hash: Buffer;
  private readonly weights = new Map<string, number>();
  private readonly fixedSigners: boolean;
  private readonly requiredThreshold: number;
  /** Signer key to its signature, in the order each signer was first accepted. */
  private readonly collected = new Map<string, xdr.DecoratedSignature>();

  constructor(options: MultiSigCoordinatorOptions) {
    try {
      this.network = options.network;
      this.networkPassphrase = getNetwork(options.network).networkPassphrase;
      this.transaction = this.parse(options.transaction);
      this.hash = Buffer.from(this.transaction.hash());

      this.requiredThreshold = options.requiredThreshold ?? 1;
      if (!Number.isInteger(this.requiredThreshold) || this.requiredThreshold < 0) {
        throw invalidInput('requiredThreshold must be a non-negative integer.');
      }

      this.fixedSigners = options.signers !== undefined;
      if (options.signers) {
        for (const { key, weight } of options.signers) {
          if (!StrKey.isValidEd25519PublicKey(key)) {
            throw invalidInput(`Signer ${String(key)} is not a valid G... address.`);
          }
          if (!Number.isInteger(weight) || weight < 0 || weight > 255) {
            throw invalidInput(`Signer ${key} has weight ${String(weight)}; weights are 0 to 255.`);
          }
          this.weights.set(key, weight);
        }
      } else {
        for (const key of this.sourceAccounts()) this.weights.set(key, 1);
      }

      // Signatures already on the starting transaction count once they verify.
      this.accept(this.transaction.signatures);
      this.transaction.signatures.length = 0;
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  private parse(input: Transaction | string): Transaction {
    if (input instanceof Transaction) {
      return TransactionBuilder.fromXDR(input.toXDR(), this.networkPassphrase) as Transaction;
    }
    let parsed: Transaction | FeeBumpTransaction;
    try {
      parsed = TransactionBuilder.fromXDR(input, this.networkPassphrase);
    } catch {
      throw invalidInput('The value is not a base64 transaction envelope.');
    }
    if (parsed instanceof FeeBumpTransaction) {
      throw invalidInput('Fee-bump envelopes are not supported: coordinate the inner transaction.');
    }
    return parsed;
  }

  private sourceAccounts(): string[] {
    const keys = [this.transaction.source, ...this.transaction.operations.map((op) => op.source)];
    return [
      ...new Set(
        keys.filter(
          (key): key is string => typeof key === 'string' && StrKey.isValidEd25519PublicKey(key),
        ),
      ),
    ];
  }

  /**
   * Verifies every signature against the candidate keys whose hint it carries, then adds the new
   * ones. Nothing is added unless every signature verifies. Returns the keys that were added.
   */
  private accept(signatures: xdr.DecoratedSignature[]): string[] {
    const verified: [string, xdr.DecoratedSignature][] = [];
    for (const decorated of signatures) {
      const hint = bytesOf(decorated.hint);
      const signature = bytesOf(decorated.signature);
      const key = [...this.weights.keys()].find(
        (candidate) =>
          Buffer.from(Keypair.fromPublicKey(candidate).signatureHint()).equals(hint) &&
          Keypair.fromPublicKey(candidate).verify(this.hash, signature),
      );
      if (!key) {
        throw new StellarKitError(
          StellarErrorCode.BAD_AUTH,
          `A signature (hint ${hint.toString('hex')}) is not a valid signature of this transaction by any of its signers.`,
        );
      }
      verified.push([key, decorated]);
    }
    const added: string[] = [];
    for (const [key, decorated] of verified) {
      if (this.collected.has(key)) continue;
      this.collected.set(key, decorated);
      added.push(key);
    }
    return added;
  }

  /** Adds the signatures in a signed envelope of this transaction. Returns the signer keys added. */
  addSignedEnvelope(envelopeXdr: string): string[] {
    try {
      const envelope = this.parse(envelopeXdr);
      if (!Buffer.from(envelope.hash()).equals(this.hash)) {
        throw new StellarKitError(
          StellarErrorCode.BAD_AUTH,
          'The envelope is for a different transaction: its hash does not match.',
        );
      }
      return this.accept(envelope.signatures);
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  /** Asks `adapter` to sign the transaction and adds its signature. Returns the signer keys added. */
  async signWithAdapter(adapter: WalletAdapter): Promise<string[]> {
    try {
      if (!this.fixedSigners) {
        const key = await adapter.getPublicKey();
        if (key && StrKey.isValidEd25519PublicKey(key) && !this.weights.has(key))
          this.weights.set(key, 1);
      }
      const signed = await adapter.signTransaction(this.unsignedCopy(), this.network);
      return this.addSignedEnvelope(signed);
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  private unsignedCopy(): Transaction {
    return TransactionBuilder.fromXDR(
      this.transaction.toXDR(),
      this.networkPassphrase,
    ) as Transaction;
  }

  /** The signers collected so far, with their weights, in the order they were accepted. */
  getCollectedSigners(): MultiSigSigner[] {
    return [...this.collected.keys()].map((key) => ({ key, weight: this.weights.get(key) ?? 0 }));
  }

  /** Weight still missing before the threshold is met; 0 once it is. */
  getRemainingWeight(): number {
    const total = this.getCollectedSigners().reduce((sum, { weight }) => sum + weight, 0);
    return Math.max(0, this.requiredThreshold - total);
  }

  /** Whether at least one signature is collected and the threshold is met. */
  isReady(): boolean {
    return this.collected.size > 0 && this.getRemainingWeight() === 0;
  }

  /** The transaction with every collected signature, as base64 envelope XDR. */
  toEnvelopeXdr(): string {
    const copy = this.unsignedCopy();
    for (const decorated of this.collected.values()) copy.signatures.push(decorated);
    return copy.toXDR();
  }
}
