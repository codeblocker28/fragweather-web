import { useEffect, useState } from 'react';

/** Debounce a value (default 150ms) for search inputs; responses arrive in worker FIFO order, so the latest query always wins. */
export function useDebounced(value: string, ms = 150): string {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
