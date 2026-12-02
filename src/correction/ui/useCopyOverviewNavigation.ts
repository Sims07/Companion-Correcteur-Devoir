import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { CopyOverviewFilter } from '../domain/copyOverview.ts';

type ViewContext = { filter: CopyOverviewFilter; filterTouched: boolean; query: string };
const initialContext: ViewContext = { filter: 'all', filterTouched: false, query: '' };

/** Session-local presentation state, scoped to a single assignment. Student search terms never enter the URL. */
export function useCopyOverviewNavigation(assignmentId: string, visible: boolean) {
  const [contexts, setContexts] = useState<Record<string, ViewContext>>({});
  const scrollPositions = useRef(new Map<string, number>());
  const update = useCallback((patch: Partial<ViewContext>) => {
    setContexts(current => {
      const previous = current[assignmentId] ?? initialContext;
      const next = { ...previous, ...patch };
      if (next.filter === previous.filter && next.filterTouched === previous.filterTouched && next.query === previous.query) return current;
      return { ...current, [assignmentId]: next };
    });
  }, [assignmentId]);
  const setFilter = useCallback((filter: CopyOverviewFilter) => update({ filter }), [update]);
  const setFilterTouched = useCallback((filterTouched: boolean) => update({ filterTouched }), [update]);
  const setQuery = useCallback((query: string) => update({ query }), [update]);

  useLayoutEffect(() => {
    if (!visible) return;
    const previous = scrollPositions.current.get(assignmentId);
    if (previous !== undefined && previous !== window.scrollY) window.scrollTo(0, previous);
    const record = () => scrollPositions.current.set(assignmentId, window.scrollY);
    window.addEventListener('scroll', record, { passive: true });
    return () => { window.removeEventListener('scroll', record); };
  }, [assignmentId, visible]);

  return { ...(contexts[assignmentId] ?? initialContext), setFilter, setFilterTouched, setQuery };
}
