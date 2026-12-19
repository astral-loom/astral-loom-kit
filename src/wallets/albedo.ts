import { Transaction } from '@stellar/stellar-sdk';
import type { AlbedoIntent } from '@albedo-link/intent';
import { CustomNetworkName, getNetwork } from '../network';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors';
import { verifySep53Message } from './sep53';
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

  /**
   * The base64 SEP-53 signature of `message`. Albedo's `sign_message` documents its signed payload
   * as derived from the public key and the message, which need not be the SEP-53 hash, so the
   * signature is verified before it is returned and refused with `INVALID_INPUT` if it is not a
   * SEP-53 signature: a caller never receives a signature `verifySep53Message` would reject.
   */
  async signMessage(message: string, options: { address?: string } = {}): Promise<string> {
    try {
      return await this.signingGuard.run(async () => {
        const albedo = await this.getAlbedo();
        const response = await albedo.signMessage(
          options.address ? { message, pubkey: options.address } : { message },
        );
        if (options.address && response.pubkey !== options.address) {
          throw new StellarKitError(
            StellarErrorCode.BAD_AUTH,
            `Albedo signed with ${response.pubkey}, not the requested ${options.address}.`,
          );
        }
        const signature = Buffer.from(response.message_signature, 'hex').toString('base64');
        let isSep53: boolean;
        try {
          isSep53 = verifySep53Message({ publicKey: response.pubkey, message, signature });
        } catch {
          isSep53 = false;
        }
        if (!isSep53) {
          throw new StellarKitError(
            StellarErrorCode.INVALID_INPUT,
            'Albedo returned a signature that is not a SEP-53 signature of this message.',
          );
        }
        return signature;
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
