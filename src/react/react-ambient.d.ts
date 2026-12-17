declare module 'react' {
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
  export function useState<S>(
    initialState: S | (() => S),
  ): [S, (value: S | ((prev: S) => S)) => void];
  export function useRef<T>(initialValue: T): MutableRefObject<T>;
  export function useMemo<T>(factory: () => T, deps: ReadonlyArray<unknown>): T;
  export function useCallback<T extends (...args: never[]) => unknown>(
    callback: T,
    deps: ReadonlyArray<unknown>,
  ): T;
  export function useEffect(effect: () => void | (() => void), deps?: ReadonlyArray<unknown>): void;
  export function createElement<P extends Record<string, unknown>>(
    type: unknown,
    props?: P | null,
    ...children: ReactNode[]
  ): ReactElement<P>;
}
