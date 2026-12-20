import { useCallback, useEffect, useRef, useState } from 'react';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import {
  InvokeContractWithWalletParams,
  SorobanInvokePhase,
  SubmitAndPollResult,
  invokeContractWithWallet,
} from '../soroban';

export type SorobanMutationPhase = 'idle' | SorobanInvokePhase | 'success' | 'error';

export type SorobanMutationVariables = Omit<
  InvokeContractWithWalletParams,
  'onPhaseChange' | 'signal'
>;

export interface UseSorobanMutationOptions<T = unknown> {
  /** Allow concurrent submissions while a mutation is already in flight. Defaults to false. */
  allowConcurrent?: boolean;
  /** Optional custom invoker (defaults to `invokeContractWithWallet`). */
  invoker?: (params: InvokeContractWithWalletParams) => Promise<SubmitAndPollResult<T>>;
  onPhaseChange?: (phase: SorobanMutationPhase) => void;
  onSuccess?: (data: SubmitAndPollResult<T>) => void;
  onError?: (error: StellarKitError) => void;
}

export interface UseSorobanMutationResult<T = unknown> {
  mutate: (variables: SorobanMutationVariables) => void;
  mutateAsync: (variables: SorobanMutationVariables) => Promise<SubmitAndPollResult<T>>;
  phase: SorobanMutationPhase;
  data: SubmitAndPollResult<T> | undefined;
  error: StellarKitError | null;
  isPending: boolean;
  reset: () => void;
}

interface MutationState<T> {
  phase: SorobanMutationPhase;
  data: SubmitAndPollResult<T> | undefined;
  error: StellarKitError | null;
}

const PENDING_PHASES = new Set<SorobanMutationPhase>([
  'fetching_account',
  'simulating',
  'awaiting_signature',
  'submitting',
  'polling',
]);

/**
 * React hook orchestrating a full Soroban state-mutating contract call:
 * `idle -> simulating -> awaiting_signature -> submitting -> polling -> success | error`.
 */
export function useSorobanMutation<T = unknown>(
  options: UseSorobanMutationOptions<T> = {},
): UseSorobanMutationResult<T> {
  const { allowConcurrent = false, invoker, onPhaseChange, onSuccess, onError } = options;

  const [state, setState] = useState<MutationState<T>>({
    phase: 'idle',
    data: undefined,
    error: null,
  });

  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);
  const runIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const optionsRef = useRef({ allowConcurrent, invoker, onPhaseChange, onSuccess, onError });
  optionsRef.current = { allowConcurrent, invoker, onPhaseChange, onSuccess, onError };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  const reset = useCallback(() => {
    runIdRef.current += 1;
    inFlightRef.current = false;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    if (mountedRef.current) {
      setState({ phase: 'idle', data: undefined, error: null });
      optionsRef.current.onPhaseChange?.('idle');
    }
  }, []);

  const mutateAsync = useCallback(
    async (variables: SorobanMutationVariables): Promise<SubmitAndPollResult<T>> => {
      if (inFlightRef.current && !optionsRef.current.allowConcurrent) {
        const err = new StellarKitError(
          StellarErrorCode.SIGNING_IN_PROGRESS,
          'A Soroban mutation is already in progress.',
        );
        throw err;
      }

      const currentRunId = ++runIdRef.current;
      inFlightRef.current = true;
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const setPhaseIfActive = (nextPhase: SorobanInvokePhase) => {
        if (!mountedRef.current || runIdRef.current !== currentRunId) return;
        setState((prev) => ({ ...prev, phase: nextPhase, error: null }));
        optionsRef.current.onPhaseChange?.(nextPhase);
      };

      try {
        const execute = optionsRef.current.invoker ?? invokeContractWithWallet<T>;
        const result = await execute({
          ...variables,
          signal: controller.signal,
          onPhaseChange: setPhaseIfActive,
        });

        if (mountedRef.current && runIdRef.current === currentRunId) {
          inFlightRef.current = false;
          setState({ phase: 'success', data: result, error: null });
          optionsRef.current.onPhaseChange?.('success');
          optionsRef.current.onSuccess?.(result);
        }

        return result;
      } catch (rawError) {
        const mapped = mapStellarError(rawError);
        if (mountedRef.current && runIdRef.current === currentRunId) {
          inFlightRef.current = false;
          setState({ phase: 'error', data: undefined, error: mapped });
          optionsRef.current.onPhaseChange?.('error');
          optionsRef.current.onError?.(mapped);
        }
        throw mapped;
      }
    },
    [],
  );

  const mutate = useCallback(
    (variables: SorobanMutationVariables): void => {
      void mutateAsync(variables).catch(() => {
        // Error is captured in hook state and forwarded to onError.
      });
    },
    [mutateAsync],
  );

  return {
    mutate,
    mutateAsync,
    phase: state.phase,
    data: state.data,
    error: state.error,
    isPending: PENDING_PHASES.has(state.phase),
    reset,
  };
}
