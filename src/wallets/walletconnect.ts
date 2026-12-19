import { StrKey, Transaction } from '@stellar/stellar-sdk';
import { CustomNetworkName, getNetwork } from '../network';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors';
import { WalletAdapter } from './adapters';
import { SigningGuard, WalletAdapterOptions } from './signing-guard';

const SIGN_METHOD = 'stellar_signXDR';
const DEFAULT_PAIRING_TIMEOUT_MS = 300_000;
const USER_DISCONNECTED = { code: 6000, message: 'User disconnected.' };

/** The parts of a WalletConnect v2 session this adapter reads. */
export interface WalletConnectSession {
  topic: string;
  /** Expiry as a Unix timestamp in seconds. */
  expiry?: number;
  namespaces: Record<string, { accounts: string[] }>;
}

/** The parts of a WalletConnect v2 `SignClient` this adapter calls. */
export interface WalletConnectSignClient {
  connect(params: {
    requiredNamespaces: Record<string, { chains: string[]; methods: string[]; events: string[] }>;
  }): Promise<{ uri?: string | undefined; approval: () => Promise<WalletConnectSession> }>;
  request(params: {
    topic: string;
    chainId: string;
    request: { method: string; params: { xdr: string } };
  }): Promise<unknown>;
  disconnect(params: { topic: string; reason: { code: number; message: string } }): Promise<void>;
  session: { getAll(): WalletConnectSession[] };
  on(event: string, listener: (args: unknown) => void): unknown;
  off(event: string, listener: (args: unknown) => void): unknown;
}

/** A `UniversalProvider`, which exposes its `SignClient` as `client`. */
export interface WalletConnectProviderLike {
  client: WalletConnectSignClient;
}

type ClientSource = WalletConnectSignClient | WalletConnectProviderLike;

/** dApp details shown by the wallet while pairing. */
export interface WalletConnectMetadata {
  name: string;
  description: string;
  url: string;
  icons: string[];
}

/** Options for {@link WalletConnectAdapter}. */
export interface WalletConnectAdapterOptions extends WalletAdapterOptions {
  /** A `SignClient` or `UniversalProvider`, or a factory that creates one. */
  client:
    | ClientSource
    | ((options: {
        projectId: string;
        metadata: WalletConnectMetadata;
      }) => ClientSource | Promise<ClientSource>);
  projectId: string;
  metadata: WalletConnectMetadata;
  /** Receives the pairing URI to show as a QR code or deep link. */
  onDisplayUri: (uri: string) => void;
  /** Networks requested while pairing. Only mainnet and testnet exist. Defaults to testnet. */
  networks?: CustomNetworkName[];
  /** Maximum time to wait for the wallet to approve a pairing. Defaults to 5 minutes. */
  pairingTimeoutMs?: number;
}

function toChainId(network: CustomNetworkName): 'stellar:pubnet' | 'stellar:testnet' {
  const { networkPassphrase } = getNetwork(network);
  if (networkPassphrase === getNetwork('mainnet').networkPassphrase) return 'stellar:pubnet';
  if (networkPassphrase === getNetwork('testnet').networkPassphrase) return 'stellar:testnet';
  throw new StellarKitError(
    StellarErrorCode.INVALID_INPUT,
    `WalletConnect has no Stellar chain for network "${network}".`,
  );
}

/** Returns the public key of the session's CAIP-10 account on `chainId`. */
function accountFor(session: WalletConnectSession, chainId: string): string | null {
  const prefix = `${chainId}:`;
  for (const account of session.namespaces.stellar?.accounts ?? []) {
    const key = account.startsWith(prefix) ? account.slice(prefix.length) : '';
    if (StrKey.isValidEd25519PublicKey(key)) return key;
  }
  return null;
}

function sessionLost(originalError?: unknown): StellarKitError {
  return new StellarKitError(
    StellarErrorCode.BAD_AUTH,
    'WalletConnect session is disconnected.',
    originalError,
    { suggestedAction: 'Connect again to create a new pairing.' },
  );
}

function expired(message: string, originalError?: unknown): StellarKitError {
  return new StellarKitError(StellarErrorCode.SIGNING_TIMEOUT, message, originalError, {
    suggestedAction: 'Start a new request and approve it in the wallet before it expires.',
  });
}

/** Classifies WalletConnect error shapes, deferring to `mapStellarError` for the rest. */
function mapWalletConnectError(error: unknown): StellarKitError {
  if (error instanceof StellarKitError) return error;
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
  const text = typeof message === 'string' ? message : '';
  if (code === 5000 || code === 5001 || code === 5002 || /rejected|disapproved/i.test(text)) {
    return new StellarKitError(StellarErrorCode.USER_REJECTED, text || 'User rejected.', error);
  }
  if (/session topic|no matching key|disconnected/i.test(text)) return sessionLost(error);
  if (/expired/i.test(text)) return expired(text, error);
  return mapStellarError(error);
}

/**
 * Wallet adapter for mobile wallets over the WalletConnect v2 `stellar`
 * namespace. The WalletConnect client is injected, so this package does not
 * depend on WalletConnect.
 *
 * @example
 * ```ts
 * const adapter = new WalletConnectAdapter({
 *   client: ({ projectId, metadata }) => SignClient.init({ projectId, metadata }),
 *   projectId: 'your-walletconnect-project-id',
 *   metadata: { name: 'My dApp', description: 'Demo', url: 'https://example.com', icons: [] },
 *   onDisplayUri: (uri) => showQrCode(uri),
 * });
 * const publicKey = await adapter.connect();
 * ```
 */
export class WalletConnectAdapter implements WalletAdapter {
  private readonly options: WalletConnectAdapterOptions;
  private readonly chains: string[];
  private readonly signingGuard: SigningGuard;
  private clientPromise: Promise<WalletConnectSignClient> | null = null;
  private listeningClient: WalletConnectSignClient | null = null;
  private session: WalletConnectSession | null = null;
  private connecting: Promise<string> | null = null;
  private generation = 0;
  /** Sessions closed here, ignored even if the client failed to delete them. */
  private readonly closedTopics = new Set<string>();
  private readonly accountListeners = new Set<(publicKey: string | null) => void>();
  private readonly disconnectListeners = new Set<() => void>();

  constructor(options: WalletConnectAdapterOptions) {
    this.options = options;
    this.chains = (options.networks ?? ['testnet']).map(toChainId);
    if (this.chains.length === 0) {
      throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'networks must not be empty.');
    }
    this.signingGuard = new SigningGuard(options);
  }

  /** WalletConnect needs no browser extension, so it can always start a pairing. */
  async isAvailable(): Promise<boolean> {
    return true;
  }

  /** Restores a stored session if there is one, otherwise starts a new pairing. */
  connect(): Promise<string> {
    if (this.connecting) return this.connecting;
    const attempt = this.open().finally(() => {
      if (this.connecting === attempt) this.connecting = null;
    });
    this.connecting = attempt;
    return attempt;
  }

  async getPublicKey(): Promise<string | null> {
    try {
      const session = await this.restore();
      return session ? this.publicKeyOf(session) : null;
    } catch {
      return null;
    }
  }

  async isConnected(): Promise<boolean> {
    return (await this.getPublicKey()) !== null;
  }

  async signTransaction(transaction: Transaction, network: CustomNetworkName): Promise<string> {
    try {
      const chainId = toChainId(network);
      if (transaction.networkPassphrase !== getNetwork(network).networkPassphrase) {
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          `Transaction was not built for the "${network}" network.`,
        );
      }
      return await this.signingGuard.run(async () => {
        const session = await this.restore();
        if (!session) throw sessionLost();
        if (!accountFor(session, chainId)) {
          throw new StellarKitError(
            StellarErrorCode.INVALID_INPUT,
            `The WalletConnect session did not approve ${chainId}.`,
          );
        }
        const client = await this.getClient();
        const response = await client.request({
          topic: session.topic,
          chainId,
          request: { method: SIGN_METHOD, params: { xdr: transaction.toXDR() } },
        });
        const signed = (response as { signedXDR?: unknown } | null)?.signedXDR;
        if (typeof signed !== 'string' || !signed) {
          throw new Error('WalletConnect wallet did not return a signed XDR.');
        }
        return signed;
      });
    } catch (error) {
      const mapped = mapWalletConnectError(error);
      if (mapped.code === StellarErrorCode.BAD_AUTH && this.session) this.endSession();
      throw mapped;
    }
  }

  /** Ends the session, or abandons a pairing that is still waiting for approval. */
  async disconnect(): Promise<void> {
    this.generation += 1;
    this.connecting = null;
    this.dropSession();
    const client = await this.getClient().catch(() => null);
    const sessions = client?.session.getAll().filter((s) => s.namespaces.stellar) ?? [];
    await Promise.all(sessions.map((session) => this.closeSession(session)));
  }

  /** Registers a listener for account changes reported by the wallet. */
  onAccountChange(listener: (publicKey: string | null) => void): () => void {
    this.accountListeners.add(listener);
    return () => this.accountListeners.delete(listener);
  }

  /** Registers a listener for sessions ended or expired outside `disconnect()`. */
  onDisconnect(listener: () => void): () => void {
    this.disconnectListeners.add(listener);
    return () => this.disconnectListeners.delete(listener);
  }

  private async open(): Promise<string> {
    const generation = this.generation;
    try {
      const restored = await this.restore();
      if (restored) return this.publicKeyOf(restored);

      const client = await this.getClient();
      const { uri, approval } = await client.connect({
        requiredNamespaces: {
          stellar: { chains: this.chains, methods: [SIGN_METHOD], events: [] },
        },
      });
      if (uri) this.options.onDisplayUri(uri);
      const session = await this.waitForApproval(approval());
      if (generation !== this.generation) {
        await this.closeSession(session);
        throw new StellarKitError(StellarErrorCode.ABORTED, 'WalletConnect pairing was cancelled.');
      }
      if (!this.chains.every((chain) => accountFor(session, chain))) {
        await this.closeSession(session);
        throw new Error('WalletConnect wallet did not return a Stellar account.');
      }
      this.activate(client, session);
      return this.publicKeyOf(session);
    } catch (error) {
      throw mapWalletConnectError(error);
    }
  }

  private waitForApproval(approval: Promise<WalletConnectSession>): Promise<WalletConnectSession> {
    const timeoutMs = this.options.pairingTimeoutMs ?? DEFAULT_PAIRING_TIMEOUT_MS;
    return new Promise((resolve, reject) => {
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        reject(expired('WalletConnect pairing expired before the wallet approved it.'));
      }, timeoutMs);
      approval.then(
        (session) => {
          clearTimeout(timer);
          // An approval that arrives too late must not leave a live session behind.
          if (timedOut) void this.closeSession(session);
          else resolve(session);
        },
        (error: unknown) => {
          clearTimeout(timer);
          reject(error);
        },
      );
    });
  }

  private getClient(): Promise<WalletConnectSignClient> {
    if (!this.clientPromise) {
      const { client, projectId, metadata } = this.options;
      this.clientPromise = Promise.resolve()
        .then(() => (typeof client === 'function' ? client({ projectId, metadata }) : client))
        .then((source) => ('client' in source ? source.client : source));
      this.clientPromise.catch(() => {
        this.clientPromise = null;
      });
    }
    return this.clientPromise;
  }

  /** Returns the current session, adopting a stored one without prompting the user. */
  private async restore(): Promise<WalletConnectSession | null> {
    const client = await this.getClient();
    const now = Date.now() / 1000;
    const live = client.session
      .getAll()
      .filter(
        (s) =>
          !this.closedTopics.has(s.topic) &&
          (!s.expiry || s.expiry > now) &&
          this.chains.every((chain) => accountFor(s, chain)),
      );
    const current = live.find((s) => s.topic === this.session?.topic) ?? live[live.length - 1];
    if (!current) {
      if (this.session) this.endSession();
      return null;
    }
    if (current.topic !== this.session?.topic) this.activate(client, current);
    return this.session;
  }

  private publicKeyOf(session: WalletConnectSession): string {
    const key = accountFor(session, this.chains[0] as string);
    if (!key) throw sessionLost();
    return key;
  }

  private activate(client: WalletConnectSignClient, session: WalletConnectSession): void {
    this.dropSession();
    this.session = session;
    this.listeningClient = client;
    client.on('session_delete', this.handleSessionEnd);
    client.on('session_expire', this.handleSessionEnd);
    client.on('session_update', this.handleSessionUpdate);
  }

  private dropSession(): void {
    const client = this.listeningClient;
    client?.off('session_delete', this.handleSessionEnd);
    client?.off('session_expire', this.handleSessionEnd);
    client?.off('session_update', this.handleSessionUpdate);
    this.listeningClient = null;
    this.session = null;
  }

  private endSession(): void {
    this.dropSession();
    for (const listener of [...this.disconnectListeners]) listener();
  }

  private readonly handleSessionEnd = (args: unknown): void => {
    const { topic } = args as { topic: string };
    if (topic === this.session?.topic) this.endSession();
  };

  private readonly handleSessionUpdate = (args: unknown): void => {
    const event = args as {
      topic: string;
      params: { namespaces: WalletConnectSession['namespaces'] };
    };
    const session = this.session;
    if (!session || event.topic !== session.topic) return;
    const chain = this.chains[0] as string;
    const previous = accountFor(session, chain);
    this.session = { ...session, namespaces: event.params.namespaces };
    const next = accountFor(this.session, chain);
    if (next === previous) return;
    for (const listener of [...this.accountListeners]) listener(next);
  };

  private async closeSession(session: WalletConnectSession): Promise<void> {
    this.closedTopics.add(session.topic);
    try {
      const client = await this.getClient();
      await client.disconnect({ topic: session.topic, reason: USER_DISCONNECTED });
    } catch {
      // The session may already be gone on the wallet or relay side.
    }
  }
}
