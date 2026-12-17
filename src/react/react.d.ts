declare module 'react' {
  export type ReactNode = unknown;
  export interface Context<T> {
    Provider: (props: { value: T; children?: ReactNode }) => ReactNode;
  }
  export interface MutableRefObject<T> {
    current: T;
  }
  export function createContext<T>(defaultValue: T): Context<T>;
  export function createElement<P extends Record<string, unknown>>(
    type: unknown,
    props?: P | null,
    ...children: ReactNode[]
  ): ReactNode;
  export function useContext<T>(context: Context<T>): T;
  export function useState<T>(
    initialState: T | (() => T),
  ): [T, (value: T | ((prev: T) => T)) => void];
  export function useRef<T>(initialValue: T): MutableRefObject<T>;
  export function useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void;
  export function useCallback<T extends (...args: never[]) => unknown>(
    callback: T,
    deps: readonly unknown[],
  ): T;
}
