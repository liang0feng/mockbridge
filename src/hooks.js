import { useCallback, useEffect, useRef, useState } from 'react';

export function useApi(loader, deps = []) {
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const depsKey = JSON.stringify(deps);

  const reload = useCallback(
    async (silent = false) => {
      if (!silent) setState((s) => ({ ...s, loading: true, error: null }));
      try {
        const data = await loaderRef.current();
        setState({ loading: false, data, error: null });
        return data;
      } catch (err) {
        setState({ loading: false, data: null, error: err.message });
        throw err;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [depsKey]
  );

  useEffect(() => {
    reload().catch(() => {});
  }, [reload]);

  return { ...state, reload, setData: (data) => setState({ loading: false, data, error: null }) };
}

export function useDebounced(value, delay = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}