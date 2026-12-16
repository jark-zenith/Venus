import { useCallback, useEffect, useRef, useState, type DependencyList } from "react";
import { toUserError } from "./errors";

export interface AsyncState<T> {
  data: T | undefined;
  error: Error | null;
  loading: boolean;
  reload: () => void;
}

/** Load data for a page; ignores stale responses when dependencies change. */
export function useAsync<T>(loader: () => Promise<T>, deps: DependencyList): AsyncState<T> {
  const [state, setState] = useState<{ data: T | undefined; error: Error | null; loading: boolean }>({
    data: undefined,
    error: null,
    loading: true,
  });
  const generation = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(loader, deps);

  const run = useCallback(() => {
    const current = ++generation.current;
    setState((previous) => ({ ...previous, loading: true, error: null }));
    load().then(
      (data) => {
        if (current === generation.current) setState({ data, error: null, loading: false });
      },
      (failure: unknown) => {
        if (current === generation.current) {
          setState((previous) => ({ data: previous.data, error: toUserError(failure), loading: false }));
        }
      },
    );
  }, [load]);

  useEffect(() => {
    run();
    return () => {
      generation.current += 1;
    };
  }, [run]);

  return { ...state, reload: run };
}
