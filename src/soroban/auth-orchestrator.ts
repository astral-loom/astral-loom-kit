import { Address, authorizeEntry, hash, Keypair, StrKey, xdr } from '@stellar/stellar-sdk';
import { CustomNetworkName, getNetwork } from '../network';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors';

/** Ledgers past the simulation's ledger an auth signature stays valid by default (about 8 minutes). */
export const DEFAULT_AUTH_EXPIRATION_WINDOW = 100;

const MAX_UINT32 = 0xffffffff;

/**
 * Signs one auth entry's preimage. It receives the `xdr.HashIdPreimage` and returns the Ed25519
 * signature of its SHA-256 hash: raw bytes, base64 text (what wallet `signAuthEntry` callbacks
 * return), or `{ signature, publicKey }`. A `Keypair` works as a signer too.
 */
export type AuthEntrySignerFn = (
  preimage: xdr.HashIdPreimage,
) => Promise<Uint8Array | string | { signature: Uint8Array | string; publicKey?: string }>;

export type AuthEntrySigner = Keypair | AuthEntrySignerFn;

export interface SignAuthEntriesForTxParams {
  /** A successful `simulateTransaction` response: its `result.auth` entries are signed. */
  simulation: { latestLedger?: number; result?: { auth?: xdr.SorobanAuthorizationEntry[] } };
  /** Signer per account address (`G...`) that the transaction needs a signature from. */
  signers: Record<string, AuthEntrySigner>;
  network: CustomNetworkName;
  /**
   * Ledger until which the signatures are valid (exclusive). Defaults to the simulation's
   * `latestLedger` plus {@link DEFAULT_AUTH_EXPIRATION_WINDOW}.
   */
  expirationLedger?: number;
}

function invalidInput(message: string): StellarKitError {
  return new StellarKitError(StellarErrorCode.INVALID_INPUT, message);
}

function decodeSignature(value: Uint8Array | string): Buffer {
  return typeof value === 'string' ? Buffer.from(value, 'base64') : Buffer.from(value);
}

function addressOf(entry: xdr.SorobanAuthorizationEntry): string | null {
  const credentials = entry.credentials;
  switch (credentials.type) {
    case 'sorobanCredentialsSourceAccount':
      return null;
    case 'sorobanCredentialsAddress':
      return Address.fromScAddress(credentials.address.address).toString();
    default:
      throw invalidInput(
        `Auth entries with ${credentials.type} credentials are not supported: sign them with authorizeEntry directly.`,
      );
  }
}

function alreadySigned(entry: xdr.SorobanAuthorizationEntry): boolean {
  const { credentials } = entry;
  return (
    credentials.type === 'sorobanCredentialsAddress' &&
    credentials.address.signature.type !== 'scvVoid'
  );
}

/**
 * A signing callback for `authorizeEntry` that also checks the signature against the account it
 * is for, so a signer holding the wrong key fails here, naming the address, instead of producing
 * a transaction the network rejects.
 */
function checkedCallback(address: string, signer: AuthEntrySigner) {
  return async (preimage: xdr.HashIdPreimage) => {
    const payload = hash(preimage.toXDR());
    let signature: Buffer;
    if (signer instanceof Keypair) {
      signature = Buffer.from(signer.sign(payload));
    } else {
      const result = await signer(preimage);
      signature =
        typeof result === 'object' && !(result instanceof Uint8Array)
          ? decodeSignature(result.signature)
          : decodeSignature(result);
    }
    if (
      StrKey.isValidEd25519PublicKey(address) &&
      !Keypair.fromPublicKey(address).verify(payload, signature)
    ) {
      throw new StellarKitError(
        StellarErrorCode.BAD_AUTH,
        `The signature returned for ${address} was not made by that account's key.`,
      );
    }
    return { signature, publicKey: address };
  };
}

/**
 * Signs every unsigned address-credential auth entry in a simulation with the signer for its
 * address, and returns the entries ready to assemble, in their original order. Source-account
 * entries (covered by the transaction signature) and entries that already carry a signature are
 * returned as they are. All required signers are checked before anything is signed, so a missing
 * one fails fast with every missing address named.
 */
export async function signAuthEntriesForTx(
  params: SignAuthEntriesForTxParams,
): Promise<xdr.SorobanAuthorizationEntry[]> {
  try {
    const { simulation, signers, network } = params;
    const { networkPassphrase } = getNetwork(network);
    const entries = simulation?.result?.auth ?? [];
    if (entries.length === 0) return [];

    let expirationLedger = params.expirationLedger;
    if (expirationLedger === undefined) {
      if (typeof simulation.latestLedger !== 'number') {
        throw invalidInput(
          'The simulation has no latestLedger, so pass expirationLedger explicitly.',
        );
      }
      expirationLedger = simulation.latestLedger + DEFAULT_AUTH_EXPIRATION_WINDOW;
    }
    if (
      !Number.isInteger(expirationLedger) ||
      expirationLedger <= 0 ||
      expirationLedger > MAX_UINT32
    ) {
      throw invalidInput('expirationLedger must be a positive uint32 integer.');
    }

    const work = entries.map((entry) => {
      const address = addressOf(entry);
      return { entry, address: address !== null && !alreadySigned(entry) ? address : null };
    });
    const missing = [
      ...new Set(
        work.flatMap(({ address }) => (address !== null && !signers[address] ? [address] : [])),
      ),
    ];
    if (missing.length > 0) {
      throw new StellarKitError(
        StellarErrorCode.BAD_AUTH,
        `No signer was given for: ${missing.join(', ')}.`,
      );
    }

    const signed: xdr.SorobanAuthorizationEntry[] = [];
    for (const { entry, address } of work) {
      if (address === null) {
        signed.push(entry);
        continue;
      }
      try {
        signed.push(
          await authorizeEntry(
            entry,
            checkedCallback(address, signers[address]!),
            expirationLedger,
            networkPassphrase,
          ),
        );
      } catch (error) {
        const mapped = mapStellarError(error);
        throw new StellarKitError(
          mapped.code,
          `Signing the auth entry for ${address} failed: ${mapped.message}`,
          error,
        );
      }
    }
    return signed;
  } catch (error) {
    throw mapStellarError(error);
  }
}
