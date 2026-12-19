import { Transaction } from '@stellar/stellar-sdk';
import { CustomNetworkName, getNetwork } from '../network';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors';
import { WalletAdapter } from './adapters';
import { SigningGuard, WalletAdapterOptions } from './signing-guard';

export type HanaPublicKeyResult = string | { publicKey: string };

export type HanaSignResult =
  string | { signedTxXdr: string } | { signedXdr: string } | { xdr: string };

export interface HanaStellarProvider {
  connect(): Promise<HanaPublicKeyResult>;
  getPublicKey(): Promise<HanaPublicKeyResult>;
  signTransaction(
    xdr: string,
    options?: { networkPassphrase?: string; address?: string },
  ): Promise<HanaSignResult>;
  isConnected?(): Promise<boolean>;
  disconnect?(): Promise<void> | void;
}

interface GlobalWithHana {
  hanaWallet?: {
    stellar?: HanaStellarProvider;
  };
  window?: {
    hanaWallet?: {
      stellar?: HanaStellarProvider;
    };
  };
}

function extractPublicKey(result: HanaPublicKeyResult | undefined): string | null {
  if (typeof result === 'string') {
    return result || null;
  }
  if (result && typeof result.publicKey === 'string' && result.publicKey) {
    return result.publicKey;
  }
  return null;
}

function extractSignedXdr(result: HanaSignResult | undefined): string | null {
  if (typeof result === 'string') {
    return result || null;
  }
  if (!result || typeof result !== 'object') {
    return null;
  }
  const candidate =
    ('signedTxXdr' in result && result.signedTxXdr) ||
    ('signedXdr' in result && result.signedXdr) ||
    ('xdr' in result && result.xdr);
  return typeof candidate === 'string' && candidate ? candidate : null;
}

function mapHanaError(error: unknown): StellarKitError {
  if (error instanceof StellarKitError) {
    return error;
  }
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (/locked/i.test(message)) {
    return new StellarKitError(
      StellarErrorCode.NOT_AUTHORIZED,
      'Hana wallet is locked. Unlock it and try again.',
      error,
    );
  }
  return mapStellarError(error);
}

/**
 * Wallet adapter for the Hana multi-chain wallet Stellar provider (`window.hanaWallet.stellar`).
 */
export class HanaAdapter implements WalletAdapter {
  private connectedPublicKey: string | null = null;
  private readonly signingGuard: SigningGuard;

  constructor(options: WalletAdapterOptions = {}) {
    this.signingGuard = new SigningGuard(options);
  }

  private getProvider(): HanaStellarProvider | undefined {
    if (typeof globalThis === 'undefined') {
      return undefined;
    }
    const globalObject = globalThis as unknown as GlobalWithHana;
    return globalObject.hanaWallet?.stellar ?? globalObject.window?.hanaWallet?.stellar;
  }

  async connect(): Promise<string> {
    try {
      const provider = this.getProvider();
      if (!provider) {
        throw new Error('Hana wallet is not installed or not available.');
      }
      const publicKey = extractPublicKey(await provider.connect());
      if (!publicKey) {
        throw new Error('Hana wallet did not return a public key.');
      }
      this.connectedPublicKey = publicKey;
      return publicKey;
    } catch (error) {
      throw mapHanaError(error);
    }
  }

  async getPublicKey(): Promise<string | null> {
    try {
      const provider = this.getProvider();
      if (!provider) {
        return null;
      }
      const publicKey = extractPublicKey(await provider.getPublicKey());
      if (!publicKey) {
        return this.connectedPublicKey;
      }
      this.connectedPublicKey = publicKey;
      return publicKey;
    } catch {
      return this.connectedPublicKey;
    }
  }

  async signTransaction(transaction: Transaction, network: CustomNetworkName): Promise<string> {
    try {
      const networkConfig = getNetwork(network);
      return await this.signingGuard.run(async () => {
        const provider = this.getProvider();
        if (!provider) {
          throw new Error('Hana wallet is not installed or not available.');
        }
        const result = await provider.signTransaction(transaction.toXDR(), {
          networkPassphrase: networkConfig.networkPassphrase,
        });
        const signedXdr = extractSignedXdr(result);
        if (!signedXdr) {
          throw new Error('Hana wallet did not return a signed transaction.');
        }
        return signedXdr;
      });
    } catch (error) {
      throw mapHanaError(error);
    }
  }

  async isConnected(): Promise<boolean> {
    const provider = this.getProvider();
    if (!provider) {
      return false;
    }
    if (typeof provider.isConnected === 'function') {
      try {
        return Boolean(await provider.isConnected());
      } catch {
        return false;
      }
    }
    return true;
  }

  async disconnect(): Promise<void> {
    const provider = this.getProvider();
    this.connectedPublicKey = null;
    if (provider && typeof provider.disconnect === 'function') {
      try {
        await provider.disconnect();
      } catch {
        // Ignore disconnect failures so local session state is always cleared.
      }
    }
  }
}
