declare module 'react' {
  type DependencyList = readonly unknown[];
  type EffectCallback = () => void | (() => void);
  type SetStateAction<S> = S | ((prevState: S) => S);
  type Dispatch<A> = (value: A) => void;

  interface MutableRefObject<T> {
    current: T;
  }

  export function useState<S>(initialState: S | (() => S)): [S, Dispatch<SetStateAction<S>>];
  export function useEffect(effect: EffectCallback, deps?: DependencyList): void;
  export function useCallback<T extends (...args: never[]) => unknown>(
    callback: T,
    deps: DependencyList,
  ): T;
  export function useRef<T>(initialValue: T): MutableRefObject<T>;
  export function useMemo<T>(factory: () => T, deps: DependencyList): T;
}
