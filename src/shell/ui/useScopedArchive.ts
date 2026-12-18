import { useCallback, useEffect, useRef, useState } from 'react';

/** A read-only archive has no reason to retain persisted rows outside its UI.
 * Updates made during a read are replayed over that snapshot; a late read from
 * a previous visit is ignored. Unsaved work belongs to the caller, not here. */
export function useScopedArchive<T>(
  enabled: boolean,
  load: () => Promise<T[]>,
  onError: (cause: unknown) => void,
  revision = 0,
) {
  const [rows, setRows] = useState<T[]>([]);
  const active = useRef(false);
  const pending = useRef<Array<(rows: T[]) => T[]> | null>(null);
  useEffect(() => {
    active.current = enabled;
    if (!enabled) {
      setRows([]);
      return;
    }
    let current = true;
    const updates: Array<(rows: T[]) => T[]> = [];
    pending.current = updates;
    void load().then((loaded) => {
      if (!current) return;
      pending.current = null;
      setRows(updates.reduce((result, update) => update(result), loaded));
    }).catch((cause) => {
      if (!current) return;
      pending.current = null;
      onError(cause);
    });
    return () => {
      current = false;
      active.current = false;
      pending.current = null;
    };
  }, [enabled, load, onError, revision]);

  const update = useCallback((change: (rows: T[]) => T[]) => {
    if (!active.current) return;
    pending.current?.push(change);
    setRows(change);
  }, []);
  return { rows, update };
}
