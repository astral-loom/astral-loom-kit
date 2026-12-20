import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StellarErrorCode, StellarKitError } from '../errors';
import type { InvokeContractWithWalletParams, SubmitAndPollResult } from '../soroban';
import type { WalletAdapter } from '../wallets';

// Minimal deterministic React hook runtime for unit-testing hooks without installing react.
type EffectRecord = {
  deps?: readonly unknown[] | undefined;
  cleanup?: (() => void) | void;
  effect: () => void | (() => void);
};

const hookRuntime = {
  states: [] as unknown[],
  refs: [] as Array<{ current: unknown }>,
  effects: [] as EffectRecord[],
  callbacks: [] as Array<{ fn: unknown; deps?: readonly unknown[] }>,
  stateIdx: 0,
  refIdx: 0,
  effectIdx: 0,
  callbackIdx: 0,
  renderFn: null as (() => void) | null,
  reset() {
    this.unmount();
    this.states = [];
    this.refs = [];
    this.effects = [];
    this.callbacks = [];
    this.stateIdx = 0;
    this.refIdx = 0;
    this.effectIdx = 0;
    this.callbackIdx = 0;
    this.renderFn = null;
  },
  depsChanged(prev?: readonly unknown[], next?: readonly unknown[]): boolean {
    if (!prev || !next) return true;
    if (prev.length !== next.length) return true;
    return prev.some((v, i) => !Object.is(v, next[i]));
  },
  flushEffects() {
    for (const rec of this.effects) {
      if (rec.cleanup) {
        rec.cleanup();
        rec.cleanup = undefined;
      }
      rec.cleanup = rec.effect();
    }
  },
  unmount() {
    for (const rec of this.effects) {
      if (rec.cleanup) {
        rec.cleanup();
        rec.cleanup = undefined;
      }
    }
  },
};

vi.mock('react', () => ({
  useState: <S>(initial: S | (() => S)) => {
    const idx = hookRuntime.stateIdx++;
    if (!(idx in hookRuntime.states)) {
      hookRuntime.states[idx] = typeof initial === 'function' ? (initial as () => S)() : initial;
    }
    const setState = (next: S | ((prev: S) => S)) => {
      const prev = hookRuntime.states[idx] as S;
      hookRuntime.states[idx] = typeof next === 'function' ? (next as (p: S) => S)(prev) : next;
      hookRuntime.renderFn?.();
    };
    return [hookRuntime.states[idx] as S, setState];
  },
  useRef: <T>(initial: T) => {
    const idx = hookRuntime.refIdx++;
    if (!(idx in hookRuntime.refs)) {
      hookRuntime.refs[idx] = { current: initial };
    }
    return hookRuntime.refs[idx] as { current: T };
  },
  useCallback: <T extends (...args: never[]) => unknown>(fn: T, deps: readonly unknown[]) => {
    const idx = hookRuntime.callbackIdx++;
    const prev = hookRuntime.callbacks[idx];
    if (!prev || hookRuntime.depsChanged(prev.deps, deps)) {
      hookRuntime.callbacks[idx] = { fn, deps };
    }
    return hookRuntime.callbacks[idx]!.fn as T;
  },
  useEffect: (effect: () => void | (() => void), deps?: readonly unknown[]) => {
    const idx = hookRuntime.effectIdx++;
    const prev = hookRuntime.effects[idx];
    if (!prev) {
      const rec: EffectRecord = { effect, deps };
      hookRuntime.effects[idx] = rec;
      rec.cleanup = effect();
    } else if (hookRuntime.depsChanged(prev.deps, deps)) {
      if (prev.cleanup) prev.cleanup();
      prev.effect = effect;
      prev.deps = deps;
      prev.cleanup = effect();
    }
  },
}));

import {
  SorobanMutationPhase,
  SorobanMutationVariables,
  UseSorobanMutationOptions,
  UseSorobanMutationResult,
  useSorobanMutation,
} from './useSorobanMutation';

function renderMutationHook<T = unknown>(options?: UseSorobanMutationOptions<T>) {
  let latest!: UseSorobanMutationResult<T>;
  const render = () => {
    hookRuntime.stateIdx = 0;
    hookRuntime.refIdx = 0;
    hookRuntime.effectIdx = 0;
    hookRuntime.callbackIdx = 0;
    latest = useSorobanMutation<T>(options);
  };
  hookRuntime.renderFn = render;
  render();
  return {
    get current() {
      return latest;
    },
    unmount: () => hookRuntime.unmount(),
  };
}

const dummyWallet: WalletAdapter = {
  connect: vi.fn(),
  getPublicKey: vi.fn(),
  signTransaction: vi.fn(),
  isConnected: vi.fn(),
};

const baseVariables: SorobanMutationVariables = {
  contractId: 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4',
  method: 'increment',
  source: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
  sourceSequence: '1',
  network: 'testnet',
  wallet: dummyWallet,
};

describe('useSorobanMutation', () => {
  beforeEach(() => {
    hookRuntime.reset();
  });

  it('transitions cleanly through idle -> simulating -> awaiting_signature -> submitting -> polling -> success', async () => {
    const phases: SorobanMutationPhase[] = [];
    const mockResult = {
      hash: 'abc123',
      status: 'SUCCESS' as const,
      ledger: 42,
      decodedResult: 99,
      response: {} as SubmitAndPollResult<number>['response'],
    };

    const invoker = vi.fn(async (params: InvokeContractWithWalletParams) => {
      params.onPhaseChange?.('simulating');
      params.onPhaseChange?.('awaiting_signature');
      params.onPhaseChange?.('submitting');
      params.onPhaseChange?.('polling');
      return mockResult;
    });

    const hook = renderMutationHook<number>({
      invoker,
      onPhaseChange: (p) => phases.push(p),
    });

    expect(hook.current.phase).toBe('idle');
    expect(hook.current.isPending).toBe(false);

    const result = await hook.current.mutateAsync(baseVariables);
    expect(result).toEqual(mockResult);
    expect(phases).toEqual([
      'simulating',
      'awaiting_signature',
      'submitting',
      'polling',
      'success',
    ]);
    expect(hook.current.phase).toBe('success');
    expect(hook.current.data).toEqual(mockResult);
    expect(hook.current.error).toBeNull();
    expect(hook.current.isPending).toBe(false);

    hook.current.reset();
    expect(hook.current.phase).toBe('idle');
    expect(hook.current.data).toBeUndefined();
    expect(hook.current.error).toBeNull();
  });

  it('surfaces mapped StellarKitError for USER_REJECTED and RESTORE_REQUIRED', async () => {
    const rejectInvoker = vi.fn(async (params: InvokeContractWithWalletParams) => {
      params.onPhaseChange?.('simulating');
      params.onPhaseChange?.('awaiting_signature');
      throw new Error('User rejected transaction signing');
    });

    const hook = renderMutationHook({ invoker: rejectInvoker });
    await expect(hook.current.mutateAsync(baseVariables)).rejects.toMatchObject({
      code: StellarErrorCode.USER_REJECTED,
    });
    expect(hook.current.phase).toBe('error');
    expect(hook.current.error).toBeInstanceOf(StellarKitError);
    expect(hook.current.error?.code).toBe(StellarErrorCode.USER_REJECTED);

    hookRuntime.reset();
    const restoreInvoker = vi.fn(async () => {
      throw { restorePreamble: { minResourceFee: '100' } };
    });
    const hook2 = renderMutationHook({ invoker: restoreInvoker });
    await expect(hook2.current.mutateAsync(baseVariables)).rejects.toMatchObject({
      code: StellarErrorCode.RESTORE_REQUIRED,
    });
    expect(hook2.current.error?.code).toBe(StellarErrorCode.RESTORE_REQUIRED);
  });

  it('prevents concurrent double-submissions by default and aborts on unmount', async () => {
    let resolvePending!: (val: SubmitAndPollResult<string>) => void;
    let capturedSignal: AbortSignal | undefined;

    const invoker = vi.fn((params: InvokeContractWithWalletParams) => {
      capturedSignal = params.signal;
      params.onPhaseChange?.('polling');
      return new Promise<SubmitAndPollResult<string>>((resolve) => {
        resolvePending = resolve;
      });
    });

    const hook = renderMutationHook<string>({ invoker });
    const firstPromise = hook.current.mutateAsync(baseVariables);
    expect(hook.current.isPending).toBe(true);

    await expect(hook.current.mutateAsync(baseVariables)).rejects.toMatchObject({
      code: StellarErrorCode.SIGNING_IN_PROGRESS,
    });

    hook.unmount();
    expect(capturedSignal?.aborted).toBe(true);

    resolvePending({
      hash: 'h1',
      status: 'SUCCESS',
      ledger: 10,
      decodedResult: 'ok',
      response: {} as SubmitAndPollResult<string>['response'],
    });
    await firstPromise;
  });
});
