import { createContext, createElement, useContext, type ReactNode } from 'react';
import type { Transaction } from '@stellar/stellar-sdk';
import type { NetworkName } from '../network';
import type { WalletWatcher, WalletWatcherOptions } from '../wallets/watcher';
import { StellarErrorCode, StellarKitError } from '../errors';

export interface WalletDescriptor {
  id: string;
  name?: string;
}

/**
 * Contract for the wallet manager provided to `StellarProvider` and consumed by `useWallet`.
 */
export interface WalletManager {
  /** Connects to the specified wallet (or the default/active wallet if omitted) and returns its public key. */
  connect(walletId?: string): Promise<string>;
  /** Disconnects the active wallet session. */
  disconnect(): Promise<void> | void;
  /** Signs a Stellar transaction using the active wallet. */
  signTransaction(transaction: Transaction, network: NetworkName): Promise<string>;
  /** Returns the currently connected public key if a session exists, or null. */
  getPublicKey?(): Promise<string | null> | string | null;
  /** Returns the currently active wallet identifier, or null. */
  getActiveWalletId?(): string | null;
  /** Returns the list of available wallet identifiers or descriptors. */
  getAvailableWallets?(): readonly (string | WalletDescriptor)[];
  /** Optional hook to start watching wallet account/network changes. */
  startWatcher?(options?: WalletWatcherOptions): WalletWatcher;
  /** Optional hook to stop any active wallet watcher on disconnect. */
  stopWatcher?(): void;
}

export interface StellarContextValue {
  walletManager: WalletManager;
  network?: NetworkName;
}

export const StellarContext = createContext<StellarContextValue | null>(null);

export interface StellarProviderProps {
  walletManager: WalletManager;
  network?: NetworkName;
  children?: ReactNode;
}

/**
 * Context provider supplying a `WalletManager` (and optional default network) to `useWallet` hooks.
 */
export function StellarProvider({
  walletManager,
  network,
  children,
}: StellarProviderProps): ReactNode {
  const value: StellarContextValue = { walletManager: walletManager as WalletManager };
  if (network !== undefined) value.network = network;
  return createElement(StellarContext.Provider, { value }, children);
}

/**
 * Retrieves the `StellarContextValue` from the nearest `StellarProvider`.
 * Throws a `StellarKitError(INVALID_INPUT)` if called outside a `StellarProvider`.
 */
export function useStellarContext(): StellarContextValue {
  const ctx = useContext(StellarContext);
  if (!ctx) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'useWallet must be used within a <StellarProvider>.',
    );
  }
  return ctx;
}
