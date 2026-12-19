import { Transaction } from '@stellar/stellar-sdk';
import type { AlbedoIntent } from '@albedo-link/intent';
import { CustomNetworkName, getNetwork } from '../network';
import { mapStellarError } from '../errors';
import { WalletAdapter } from './adapters';
import { SigningGuard, WalletAdapterOptions } from './signing-guard';

function toAlbedoNetwork(network: CustomNetworkName): string {
  const networkConfig = getNetwork(network);
  if (network === 'mainnet') return 'public';
  if (network === 'testnet') return 'testnet';
  return networkConfig.networkPassphrase;
}

export class AlbedoAdapter implements WalletAdapter {
  private connectedPublicKey: string | null = null;
  private readonly signingGuard: SigningGuard;

  constructor(options: WalletAdapterOptions = {}) {
    this.signingGuard = new SigningGuard(options);
  }

  private async getAlbedo(): Promise<AlbedoIntent> {
    const albedoIntent = await import('@albedo-link/intent');
    return (
      (albedoIntent as unknown as { default: AlbedoIntent }).default ||
      (albedoIntent as unknown as AlbedoIntent)
    );
  }

  async connect(): Promise<string> {
    try {
      const albedo = await this.getAlbedo();
      const response = await albedo.publicKey({});
      this.connectedPublicKey = response.pubkey;
      return response.pubkey;
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  async getPublicKey(): Promise<string | null> {
    // Albedo does not expose a silent key query; return the session key cached from connect().
    return this.connectedPublicKey;
  }

  async signTransaction(transaction: Transaction, network: CustomNetworkName): Promise<string> {
    try {
      const albedoNetwork = toAlbedoNetwork(network);
      return await this.signingGuard.run(async () => {
        const albedo = await this.getAlbedo();
        const response = await albedo.tx({
          xdr: transaction.toXDR(),
          network: albedoNetwork,
        });
        return response.signed_envelope_xdr;
      });
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  async isConnected(): Promise<boolean> {
    return typeof window !== 'undefined';
  }

  disconnect(): void {
    this.connectedPublicKey = null;
  }
}
