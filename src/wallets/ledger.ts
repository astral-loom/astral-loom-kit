import { StrKey, Transaction, xdr } from '@stellar/stellar-sdk';
import { CustomNetworkName, getNetwork } from '../network';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors';
import { WalletAdapter } from './adapters';
import { SigningGuard, WalletAdapterOptions } from './signing-guard';

export interface Transport {
  send(cla: number, ins: number, p1: number, p2: number, data?: Uint8Array): Promise<Uint8Array>;
  close?(): Promise<void>;
}

export interface LedgerAdapterOptions extends WalletAdapterOptions {
  /** BIP-32 derivation path for the Stellar account. Defaults to SEP-0005 `44'/148'/0'`. */
  derivationPath?: string;
  /** Optional transport factory, useful for custom transports and tests. */
  transportFactory?: () => Promise<Transport>;
}

const DEFAULT_DERIVATION_PATH = "44'/148'/0'";
const LEDGER_CLA = 0xe0;
const INS_GET_PUBLIC_KEY = 0x02;
const INS_SIGN_TRANSACTION = 0x04;
const P1_FIRST = 0x00;
const P1_MORE = 0x80;
const P2_LAST = 0x00;
const P2_MORE = 0x80;
const P2_NON_CONFIRM = 0x00;
const P2_CONFIRM = 0x01;
const APDU_MAX_PAYLOAD = 255;
const SW_OK = 0x9000;

const APDU_ERROR_MAP: Record<number, { code: StellarErrorCode; message: string }> = {
  0x6985: {
    code: StellarErrorCode.USER_REJECTED,
    message: 'Ledger user rejected the request.',
  },
  0x6e00: {
    code: StellarErrorCode.WALLET_NOT_INSTALLED,
    message: 'The Stellar app is not open on the Ledger device.',
  },
  0x6804: {
    code: StellarErrorCode.NOT_AUTHORIZED,
    message: 'Ledger device is locked. Unlock it and try again.',
  },
};

function parseDerivationPath(path: string): number[] {
  const trimmed = path.trim();
  if (!trimmed) {
    throw new StellarKitError(
      StellarErrorCode.VALIDATION_ERROR,
      'Ledger derivation path must be a non-empty BIP-32 path.',
    );
  }
  const parts = trimmed.split('/');
  return parts.map((part) => {
    const value = Number(part.replace(/['h]$/i, ''));
    if (!Number.isInteger(value) || value < 0 || value > 0x7fffffff) {
      throw new StellarKitError(
        StellarErrorCode.VALIDATION_ERROR,
        `Invalid Ledger derivation path component: ${part}`,
      );
    }
    return (value | 0x80000000) >>> 0;
  });
}

function serializePath(path: string): Buffer {
  const components = parseDerivationPath(path);
  const buffer = Buffer.alloc(1 + components.length * 4);
  buffer.writeUInt8(components.length, 0);
  components.forEach((component, index) => {
    buffer.writeUInt32BE(component, 1 + index * 4);
  });
  return buffer;
}

function extractStatusCodes(error: unknown): number[] {
  const codes: number[] = [];
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    const record = current as {
      statusCode?: unknown;
      id?: unknown;
      cause?: unknown;
      error?: unknown;
    };
    for (const candidate of [record.statusCode, record.id]) {
      if (typeof candidate === 'number' && Number.isInteger(candidate)) {
        codes.push(candidate);
      } else if (typeof candidate === 'string' && /^(0x)?[0-9a-f]+$/i.test(candidate)) {
        const parsed = Number(candidate);
        if (Number.isInteger(parsed)) {
          codes.push(parsed);
        }
      }
    }
    current = record.cause ?? record.error;
  }
  return codes;
}

function mapLedgerError(error: unknown): StellarKitError {
  if (error instanceof StellarKitError) {
    return error;
  }
  for (const statusCode of extractStatusCodes(error)) {
    const mapped = APDU_ERROR_MAP[statusCode];
    if (mapped) {
      return new StellarKitError(mapped.code, mapped.message, error);
    }
  }
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (/user refused|user rejected|user denied|declined to sign/i.test(message)) {
    return new StellarKitError(
      StellarErrorCode.USER_REJECTED,
      'Ledger user rejected the request.',
      error,
    );
  }
  const lowerMessage = message.toLowerCase();
  const appIndex = lowerMessage.indexOf('app');
  const notIndex = appIndex !== -1 ? lowerMessage.indexOf('not', appIndex + 3) : -1;
  const appNotOpenOrStarted =
    notIndex !== -1 &&
    (lowerMessage.includes('open', notIndex + 3) || lowerMessage.includes('started', notIndex + 3));
  if (lowerMessage.includes('not open') || appNotOpenOrStarted) {
    return new StellarKitError(
      StellarErrorCode.WALLET_NOT_INSTALLED,
      'The Stellar app is not open on the Ledger device.',
      error,
    );
  }
  if (/locked/i.test(message)) {
    return new StellarKitError(
      StellarErrorCode.NOT_AUTHORIZED,
      'Ledger device is locked. Unlock it and try again.',
      error,
    );
  }
  return mapStellarError(error);
}

async function createDefaultTransport(): Promise<Transport> {
  try {
    const moduleName = '@ledgerhq/hw-transport-webhid';
    const module = (await import(/* @vite-ignore */ moduleName)) as {
      default?: { create: () => Promise<Transport> };
    };
    const WebHidTransport = module.default;
    if (!WebHidTransport || typeof WebHidTransport.create !== 'function') {
      throw new Error('Ledger WebHID transport is not available.');
    }
    return await WebHidTransport.create();
  } catch {
    throw new Error('Ledger WebHID transport is not installed or not available.');
  }
}

async function sendApdu(
  transport: Transport,
  instruction: number,
  p1: number,
  p2: number,
  data: Buffer,
): Promise<Buffer> {
  const response = Buffer.from(await transport.send(LEDGER_CLA, instruction, p1, p2, data));
  if (response.length < 2) {
    return response;
  }
  const statusCode = response.readUInt16BE(response.length - 2);
  if (statusCode !== SW_OK) {
    const error = new Error(
      `Ledger APDU failed with status code 0x${statusCode.toString(16).padStart(4, '0')}.`,
    ) as Error & { statusCode?: number };
    error.statusCode = statusCode;
    throw error;
  }
  return response.subarray(0, -2);
}

/**
 * Wallet adapter for Ledger hardware wallets using the Stellar app APDU protocol.
 *
 * The `@ledgerhq/*` packages stay optional: callers can inject any transport
 * compatible with {@link Transport}, or the adapter dynamically loads
 * `@ledgerhq/hw-transport-webhid` when no transport factory is provided.
 */
export class LedgerAdapter implements WalletAdapter {
  private readonly derivationPath: string;
  private readonly transportFactory: (() => Promise<Transport>) | undefined;
  private readonly signingGuard: SigningGuard;
  private transport: Transport | null = null;
  private publicKey: string | null = null;
  private signatureHint: Buffer | null = null;

  constructor(options: LedgerAdapterOptions = {}) {
    this.derivationPath = options.derivationPath ?? DEFAULT_DERIVATION_PATH;
    this.transportFactory = options.transportFactory;
    this.signingGuard = new SigningGuard(options);
    // Validate the derivation path eagerly so configuration errors surface early.
    parseDerivationPath(this.derivationPath);
  }

  async connect(verifyOnDevice = false): Promise<string> {
    try {
      let transport = this.transport;
      if (!transport) {
        transport = this.transportFactory
          ? await this.transportFactory()
          : await createDefaultTransport();
        this.transport = transport;
      }
      const pathBuffer = serializePath(this.derivationPath);
      const response = await sendApdu(
        transport,
        INS_GET_PUBLIC_KEY,
        P1_FIRST,
        verifyOnDevice ? P2_CONFIRM : P2_NON_CONFIRM,
        pathBuffer,
      );
      if (response.length !== 32) {
        throw new Error('Ledger returned an invalid Stellar public key.');
      }
      const publicKey = StrKey.encodeEd25519PublicKey(response);
      this.publicKey = publicKey;
      this.signatureHint = Buffer.from(response.subarray(response.length - 4));
      return publicKey;
    } catch (error) {
      await this.resetTransport();
      throw mapLedgerError(error);
    }
  }

  async getPublicKey(): Promise<string | null> {
    const transport = this.transport;
    if (!transport) {
      return null;
    }
    try {
      const response = await sendApdu(
        transport,
        INS_GET_PUBLIC_KEY,
        P1_FIRST,
        P2_NON_CONFIRM,
        serializePath(this.derivationPath),
      );
      if (response.length !== 32) {
        return this.publicKey;
      }
      const publicKey = StrKey.encodeEd25519PublicKey(response);
      this.publicKey = publicKey;
      this.signatureHint = Buffer.from(response.subarray(response.length - 4));
      return publicKey;
    } catch {
      return this.publicKey;
    }
  }

  async signTransaction(transaction: Transaction, network: CustomNetworkName): Promise<string> {
    try {
      getNetwork(network);
      return await this.signingGuard.run(async () => {
        if (!this.transport) {
          throw new Error('Ledger device is not connected.');
        }
        if (!this.publicKey || !this.signatureHint) {
          const publicKey = await this.connect();
          if (!publicKey || !this.signatureHint) {
            throw new Error('Ledger device is not connected.');
          }
        }
        const transport = this.transport;
        const hint = this.signatureHint;
        if (!transport || !hint) {
          throw new Error('Ledger device is not connected.');
        }
        const signatureBase = Buffer.from(transaction.signatureBase());
        const payload = Buffer.concat([serializePath(this.derivationPath), signatureBase]);
        let signature: Buffer = Buffer.alloc(0);
        let offset = 0;
        let first = true;
        while (offset < payload.length) {
          const chunk = payload.subarray(offset, offset + APDU_MAX_PAYLOAD);
          const isLast = offset + chunk.length >= payload.length;
          signature = await sendApdu(
            transport,
            INS_SIGN_TRANSACTION,
            first ? P1_FIRST : P1_MORE,
            isLast ? P2_LAST : P2_MORE,
            chunk,
          );
          offset += chunk.length;
          first = false;
        }
        transaction.addDecoratedSignature(
          new xdr.DecoratedSignature({
            hint,
            signature: Buffer.from(signature),
          }),
        );
        return transaction.toXDR();
      });
    } catch (error) {
      throw mapLedgerError(error);
    }
  }

  async isConnected(): Promise<boolean> {
    return this.transport !== null;
  }

  async disconnect(): Promise<void> {
    await this.resetTransport();
  }

  private async resetTransport(): Promise<void> {
    const transport = this.transport;
    this.transport = null;
    this.publicKey = null;
    this.signatureHint = null;
    if (transport?.close) {
      try {
        await transport.close();
      } catch {
        // Ignore close failures so local session state is always cleared.
      }
    }
  }
}
