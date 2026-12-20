import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Horizon, rpc } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError } from '../errors';

type EffectRecord = {
  deps?: readonly unknown[] | undefined;
  cleanup?: (() => void) | void;
  effect: () => void | (() => void);
};

const hookRuntime = {
  states: [] as unknown[],
  effects: [] as EffectRecord[],
  stateIdx: 0,
  effectIdx: 0,
  renderFn: null as (() => void) | null,
  reset() {
    this.unmount();
    this.states = [];
    this.effects = [];
    this.stateIdx = 0;
    this.effectIdx = 0;
    this.renderFn = null;
  },
  depsChanged(prev?: readonly unknown[], next?: readonly unknown[]): boolean {
    if (!prev || !next) return true;
    if (prev.length !== next.length) return true;
    return prev.some((v, i) => !Object.is(v, next[i]));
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
  UseTransactionStatusOptions,
  UseTransactionStatusResult,
  useTransactionStatus,
} from './useTransactionStatus';

function renderStatusHook<T = unknown>(initialOptions: UseTransactionStatusOptions) {
  let options = initialOptions;
  let latest!: UseTransactionStatusResult<T>;
  const render = () => {
    hookRuntime.stateIdx = 0;
    hookRuntime.effectIdx = 0;
    latest = useTransactionStatus<T>(options);
  };
  hookRuntime.renderFn = render;
  render();
  return {
    get current() {
      return latest;
    },
    rerender(nextOptions: UseTransactionStatusOptions) {
      options = nextOptions;
      render();
    },
    unmount() {
      hookRuntime.unmount();
    },
  };
}

describe('useTransactionStatus', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    hookRuntime.reset();
  });

  afterEach(() => {
    hookRuntime.reset();
    vi.useRealTimers();
  });

  it('stays idle when hash is empty', () => {
    const hook = renderStatusHook({ hash: '' });
    expect(hook.current.status).toBe('idle');
    expect(hook.current.error).toBeNull();
  });

  it('polls Soroban RPC from pending -> success and stops polling', async () => {
    const getTransaction = vi
      .fn()
      .mockResolvedValueOnce({ status: rpc.Api.GetTransactionStatus.NOT_FOUND })
      .mockResolvedValueOnce({
        status: rpc.Api.GetTransactionStatus.SUCCESS,
        ledger: 777,
      });

    const sorobanServer = { getTransaction } as unknown as rpc.Server;
    const hook = renderStatusHook({
      hash: 'soroban-hash-1',
      mode: 'soroban',
      sorobanServer,
      pollIntervalMs: 500,
      maxAttempts: 5,
    });

    expect(hook.current.status).toBe('pending');
    await vi.advanceTimersByTimeAsync(0);
    expect(getTransaction).toHaveBeenCalledTimes(1);
    expect(hook.current.status).toBe('pending');

    await vi.advanceTimersByTimeAsync(500);
    expect(getTransaction).toHaveBeenCalledTimes(2);
    expect(hook.current.status).toBe('success');
    expect(hook.current.ledger).toBe(777);

    await vi.advanceTimersByTimeAsync(2000);
    expect(getTransaction).toHaveBeenCalledTimes(2);
  });

  it('handles Soroban FAILED status and timeout paths', async () => {
    const failServer = {
      getTransaction: vi.fn().mockResolvedValue({
        status: rpc.Api.GetTransactionStatus.FAILED,
        ledger: 888,
      }),
    } as unknown as rpc.Server;

    const failHook = renderStatusHook({
      hash: 'soroban-fail',
      mode: 'soroban',
      sorobanServer: failServer,
      pollIntervalMs: 200,
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(failHook.current.status).toBe('failed');
    expect(failHook.current.ledger).toBe(888);
    expect(failHook.current.error).toBeInstanceOf(StellarKitError);

    hookRuntime.reset();

    const timeoutServer = {
      getTransaction: vi.fn().mockResolvedValue({
        status: rpc.Api.GetTransactionStatus.NOT_FOUND,
      }),
    } as unknown as rpc.Server;

    const timeoutHook = renderStatusHook({
      hash: 'soroban-timeout',
      mode: 'soroban',
      sorobanServer: timeoutServer,
      pollIntervalMs: 200,
      maxAttempts: 2,
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(timeoutHook.current.status).toBe('pending');
    await vi.advanceTimersByTimeAsync(200);
    expect(timeoutHook.current.status).toBe('timeout');
    expect(timeoutHook.current.error?.code).toBe(StellarErrorCode.TX_EXPIRED);
  });

  it('polls Horizon /transactions/:hash across 404 -> success', async () => {
    const call = vi
      .fn()
      .mockRejectedValueOnce({ response: { status: 404 } })
      .mockResolvedValueOnce({ successful: true, ledger_attr: 999 });

    const horizonServer = {
      transactions: () => ({
        transaction: () => ({ call }),
      }),
    } as unknown as Horizon.Server;

    const hook = renderStatusHook({
      hash: 'horizon-hash-1',
      mode: 'horizon',
      horizonServer,
      pollIntervalMs: 300,
      maxAttempts: 4,
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(hook.current.status).toBe('pending');

    await vi.advanceTimersByTimeAsync(300);
    expect(hook.current.status).toBe('success');
    expect(hook.current.ledger).toBe(999);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it('stops polling deterministically on unmount or hash change', async () => {
    const getTransaction = vi.fn().mockResolvedValue({
      status: rpc.Api.GetTransactionStatus.NOT_FOUND,
    });
    const sorobanServer = { getTransaction } as unknown as rpc.Server;

    const hook = renderStatusHook({
      hash: 'hash-a',
      mode: 'soroban',
      sorobanServer,
      pollIntervalMs: 500,
      maxAttempts: 10,
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(getTransaction).toHaveBeenCalledWith('hash-a');

    hook.rerender({
      hash: 'hash-b',
      mode: 'soroban',
      sorobanServer,
      pollIntervalMs: 500,
      maxAttempts: 10,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(getTransaction).toHaveBeenCalledWith('hash-b');

    const countBeforeUnmount = getTransaction.mock.calls.length;
    hook.unmount();
    await vi.advanceTimersByTimeAsync(5000);
    expect(getTransaction.mock.calls.length).toBe(countBeforeUnmount);
  });
});
