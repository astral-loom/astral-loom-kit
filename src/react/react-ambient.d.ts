declare module 'react' {
  type DependencyList = readonly unknown[];
  type EffectCallback = () => void | (() => void);
  type SetStateAction<S> = S | ((prevState: S) => S);
  type Dispatch<A> = (value: A) => void;

  interface MutableRefObject<T> {
    current: T;
  }

  export type ReactNode = unknown;
  export type ReactElement<P = unknown> = {
    type: unknown;
    props: P;
    key: string | null;
  };
  export interface Context<T> {
    Provider: (props: { value: T; children?: ReactNode }) => ReactElement | null;
    displayName?: string;
  }
  export interface MutableRefObject<T> {
    current: T;
  }
  export function createContext<T>(defaultValue: T): Context<T>;
  export function useContext<T>(context: Context<T>): T;
  export function useState<S>(initialState: S | (() => S)): [S, Dispatch<SetStateAction<S>>];
  export function useEffect(effect: EffectCallback, deps?: DependencyList): void;
  export function useCallback<T extends (...args: never[]) => unknown>(
    callback: T,
    deps: DependencyList,
  ): T;
  export function useRef<T>(initialValue: T): MutableRefObject<T>;
  export function useMemo<T>(factory: () => T, deps: DependencyList): T;
  export function createElement<P extends Record<string, unknown>>(
    type: unknown,
    props?: P | null,
    ...children: ReactNode[]
  ): ReactElement<P>;
}
