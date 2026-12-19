import { useCallback, useEffect, useRef, useState } from 'react';
import type { Transaction } from '@stellar/stellar-sdk';
import type { NetworkName } from '../network';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { useStellarContext, type WalletDescriptor } from './context';

export type WalletStatus = 'idle' | 'connecting' | 'connected' | 'error';

export interface UseWalletOptions {
  /** Whether to check `walletManager.getPublicKey()` on mount to restore an existing session. Defaults to true. */
  autoReconnect?: boolean;
}

export interface UseWalletResult {
  publicKey: string | null;
  status: WalletStatus;
  activeWalletId: string | null;
  availableWallets: readonly (string | WalletDescriptor)[];
  error: StellarKitError | null;
  connect: (walletId?: string) => Promise<string | null>;
  disconnect: () => Promise<void>;
  signTransaction: (transaction: Transaction, network?: NetworkName) => Promise<string>;
  clearError: () => void;
}

/**
 * React hook for connecting, switching, disconnecting, and signing with Stellar wallets
 * backed by `WalletManager` from `StellarProvider`.
 * Guards all async state updates against component unmounts and stale connection attempts.
 */
export function useWallet(options: UseWalletOptions = {}): UseWalletResult {
  const { autoReconnect = true } = options;
  const { walletManager, network: defaultNetwork } = useStellarContext();

  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [status, setStatus] = useState<WalletStatus>('idle');
  const [activeWalletId, setActiveWalletId] = useState<string | null>(
    () => walletManager.getActiveWalletId?.() ?? null,
  );
  const [availableWallets, setAvailableWallets] = useState<readonly (string | WalletDescriptor)[]>(
    () => walletManager.getAvailableWallets?.() ?? [],
  );
  const [error, setError] = useState<StellarKitError | null>(null);

  const mountedRef = useRef(true);
  const attemptIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      attemptIdRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (walletManager.getAvailableWallets) {
      setAvailableWallets(walletManager.getAvailableWallets());
    }
  }, [walletManager]);

  useEffect(() => {
    if (!autoReconnect || !walletManager.getPublicKey) {
      return;
    }

    const attemptId = ++attemptIdRef.current;

    void Promise.resolve()
      .then(() => walletManager.getPublicKey?.())
      .then((existingKey) => {
        if (!mountedRef.current || attemptId !== attemptIdRef.current) {
          return;
        }
        if (existingKey) {
          setPublicKey(existingKey);
          setActiveWalletId(walletManager.getActiveWalletId?.() ?? null);
          setStatus('connected');
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!mountedRef.current || attemptId !== attemptIdRef.current) {
          return;
        }
        setError(mapStellarError(err));
        setStatus('error');
      });
  }, [autoReconnect, walletManager]);

  const connect = useCallback(
    async (walletId?: string): Promise<string | null> => {
      const attemptId = ++attemptIdRef.current;

      if (mountedRef.current) {
        setStatus('connecting');
        setError(null);
      }

      try {
        const key = await walletManager.connect(walletId);
        if (!mountedRef.current || attemptId !== attemptIdRef.current) {
          return null;
        }
        setPublicKey(key);
        setActiveWalletId(walletId ?? walletManager.getActiveWalletId?.() ?? null);
        setStatus('connected');
        setError(null);
        return key;
      } catch (err: unknown) {
        const mapped = mapStellarError(err);
        if (mountedRef.current && attemptId === attemptIdRef.current) {
          setError(mapped);
          setStatus('error');
        }
        throw mapped;
      }
    },
    [walletManager],
  );

  const disconnect = useCallback(async (): Promise<void> => {
    const attemptId = ++attemptIdRef.current;

    try {
      walletManager.stopWatcher?.();
      await walletManager.disconnect();
      if (!mountedRef.current || attemptId !== attemptIdRef.current) {
        return;
      }
      setPublicKey(null);
      setActiveWalletId(null);
      setStatus('idle');
      setError(null);
    } catch (err: unknown) {
      const mapped = mapStellarError(err);
      if (mountedRef.current && attemptId === attemptIdRef.current) {
        setError(mapped);
        setStatus('error');
      }
      throw mapped;
    }
  }, [walletManager]);

  const signTransaction = useCallback(
    async (transaction: Transaction, network?: NetworkName): Promise<string> => {
      const targetNetwork = network ?? defaultNetwork;
      if (!targetNetwork) {
        const missingNetworkError = new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          'A network must be provided to signTransaction() or configured on <StellarProvider>.',
        );
        if (mountedRef.current) {
          setError(missingNetworkError);
        }
        throw missingNetworkError;
      }

      try {
        const signed = await walletManager.signTransaction(transaction, targetNetwork);
        if (mountedRef.current) {
          setError(null);
        }
        return signed;
      } catch (err: unknown) {
        const mapped = mapStellarError(err);
        if (mountedRef.current) {
          setError(mapped);
        }
        throw mapped;
      }
    },
    [walletManager, defaultNetwork],
  );

  const clearError = useCallback((): void => {
    if (!mountedRef.current) {
      return;
    }
    setError(null);
    setStatus((prev) => (prev === 'error' ? (publicKey ? 'connected' : 'idle') : prev));
  }, [publicKey]);

  return {
    publicKey,
    status,
    activeWalletId,
    availableWallets,
    error,
    connect,
    disconnect,
    signTransaction,
    clearError,
  };
}
