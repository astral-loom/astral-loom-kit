import { Transaction } from '@stellar/stellar-sdk';
import { CustomNetworkName, getNetwork } from '../network';
import { mapStellarError } from '../errors';
import { WalletAdapter } from './adapters';
import { SigningGuard, WalletAdapterOptions } from './signing-guard';

export interface XBullSDK {
  connect(permissions: {
    canRequestPublicKey?: boolean;
    canRequestSign?: boolean;
  }): Promise<string | void>;
  getPublicKey(): Promise<string>;
  signXDR(xdr: string, options?: { network?: string; publicKey?: string }): Promise<string>;
}

interface GlobalWithXBull {
  xBullSDK?: XBullSDK;
}

/**
 * Wallet adapter for the xBull browser extension (`window.xBullSDK`).
 */
export class XBullAdapter implements WalletAdapter {
  private connectedPublicKey: string | null = null;
  private readonly signingGuard: SigningGuard;

  constructor(options: WalletAdapterOptions = {}) {
    this.signingGuard = new SigningGuard(options);
  }

  private getSDK(): XBullSDK | undefined {
    if (typeof globalThis === 'undefined') {
      return undefined;
    }
    return (globalThis as unknown as GlobalWithXBull).xBullSDK;
  }

  async connect(): Promise<string> {
    try {
      const sdk = this.getSDK();
      if (!sdk) {
        throw new Error('xBull extension is not installed or not available.');
      }
      const connectResult = await sdk.connect({
        canRequestPublicKey: true,
        canRequestSign: true,
      });
      const publicKey =
        typeof connectResult === 'string' && connectResult
          ? connectResult
          : await sdk.getPublicKey();
      if (!publicKey) {
        throw new Error('xBull did not return a public key.');
      }
      this.connectedPublicKey = publicKey;
      return publicKey;
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  async getPublicKey(): Promise<string | null> {
    try {
      const sdk = this.getSDK();
      if (!sdk) return null;
      const publicKey = await sdk.getPublicKey();
      if (!publicKey) return null;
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
        const sdk = this.getSDK();
        if (!sdk) {
          throw new Error('xBull extension is not installed or not available.');
        }
        const signedXdr = await sdk.signXDR(transaction.toXDR(), {
          network: networkConfig.networkPassphrase,
        });
        return signedXdr;
      });
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  async isConnected(): Promise<boolean> {
    return Boolean(this.getSDK());
  }

  disconnect(): void {
    this.connectedPublicKey = null;
  }
}
