import { Transaction } from '@stellar/stellar-sdk';
import { CustomNetworkName } from '../network';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors';
import { WalletAdapter } from './adapters';
import { SigningGuard, WalletAdapterOptions } from './signing-guard';

export type RabetNetwork = 'mainnet' | 'testnet';

export interface RabetProvider {
  connect(): Promise<{ publicKey: string } | string>;
  sign(xdr: string, network: RabetNetwork): Promise<{ xdr: string } | string>;
  close(): Promise<void> | void;
  isUnlocked(): Promise<boolean>;
}

interface GlobalWithRabet {
  rabet?: RabetProvider;
  window?: {
    rabet?: RabetProvider;
  };
}

function toRabetNetwork(network: CustomNetworkName): RabetNetwork {
  if (network === 'mainnet') {
    return 'mainnet';
  }
  if (network === 'testnet') {
    return 'testnet';
  }
  throw new StellarKitError(
    StellarErrorCode.VALIDATION_ERROR,
    `Rabet does not support network: ${network}. Supported networks are mainnet and testnet.`,
  );
}

function mapRabetError(error: unknown): StellarKitError {
  if (error instanceof StellarKitError) {
    return error;
  }
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (/cancel|reject|den(?:y|ied|ied)|declin/i.test(message)) {
    return new StellarKitError(
      StellarErrorCode.USER_REJECTED,
      message || 'Rabet user rejected the request.',
      error,
    );
  }
  return mapStellarError(error);
}

/**
 * Wallet adapter for the Rabet browser extension (`window.rabet`).
 */
export class RabetAdapter implements WalletAdapter {
  private connectedPublicKey: string | null = null;
  private readonly signingGuard: SigningGuard;

  constructor(options: WalletAdapterOptions = {}) {
    this.signingGuard = new SigningGuard(options);
  }

  private getProvider(): RabetProvider | undefined {
    if (typeof globalThis === 'undefined') {
      return undefined;
    }
    const globalObject = globalThis as unknown as GlobalWithRabet;
    return globalObject.window?.rabet ?? globalObject.rabet;
  }

  async connect(): Promise<string> {
    try {
      const provider = this.getProvider();
      if (!provider) {
        throw new Error('Rabet extension is not installed or not available.');
      }
      const result = await provider.connect();
      const publicKey = typeof result === 'string' ? result : result?.publicKey;
      if (!publicKey) {
        throw new Error('Rabet did not return a public key.');
      }
      this.connectedPublicKey = publicKey;
      return publicKey;
    } catch (error) {
      throw mapRabetError(error);
    }
  }

  async getPublicKey(): Promise<string | null> {
    return this.connectedPublicKey;
  }

  async signTransaction(transaction: Transaction, network: CustomNetworkName): Promise<string> {
    try {
      const rabetNetwork = toRabetNetwork(network);
      return await this.signingGuard.run(async () => {
        const provider = this.getProvider();
        if (!provider) {
          throw new Error('Rabet extension is not installed or not available.');
        }
        const result = await provider.sign(transaction.toXDR(), rabetNetwork);
        const signedXdr = typeof result === 'string' ? result : result?.xdr;
        if (!signedXdr) {
          throw new Error('Rabet did not return a signed transaction.');
        }
        return signedXdr;
      });
    } catch (error) {
      throw mapRabetError(error);
    }
  }

  async isConnected(): Promise<boolean> {
    const provider = this.getProvider();
    if (!provider) {
      return false;
    }
    try {
      return Boolean(await provider.isUnlocked());
    } catch {
      return false;
    }
  }

  async disconnect(): Promise<void> {
    const provider = this.getProvider();
    this.connectedPublicKey = null;
    if (!provider) {
      return;
    }
    try {
      await provider.close();
    } catch {
      // Ignore close failures so local session state is always cleared.
    }
  }
}
