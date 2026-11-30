import { SharedResponsesContextLost, type SharedResponsesParent } from '../../shared/domain/sharedResponsesContext.ts';
import { isRetryableDiagramFailure } from '../domain/diagramRetryPolicy.ts';

export interface SharedDiagramEvent {
  phase: 'creating' | 'rebuilding' | 'fallback';
  cause?: string;
  models?: 'decision' | 'generation' | 'both';
}

/** One instance per grading run. Concurrent failures from an obsolete parent join
 * the replacement already in flight, even after that replacement has completed. */
export function sharedDiagramParent(create: () => Promise<SharedResponsesParent>, signal?: AbortSignal,
  onEvent?: (event: SharedDiagramEvent) => void, lazy = false) {
  let parent: Promise<SharedResponsesParent | undefined> | undefined;
  let rebuilt = false;
  const describe = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);
  const fallback = (cause: unknown) => {
    onEvent?.({ phase: 'fallback', cause: describe(cause) });
    return undefined;
  };
  async function prepare(phase: 'creating' | 'rebuilding', cause?: unknown): Promise<SharedResponsesParent | undefined> {
    signal?.throwIfAborted();
    onEvent?.({ phase, ...(cause ? { cause: describe(cause) } : {}) });
    try {
      const id = await create();
      signal?.throwIfAborted();
      return id;
    } catch (failure) {
      signal?.throwIfAborted();
      if (!rebuilt && isRetryableDiagramFailure(failure)) {
        rebuilt = true;
        return prepare('rebuilding', failure);
      }
      return fallback(failure);
    }
  }
  if (!lazy) parent = prepare('creating');
  return {
    current: () => parent ??= prepare('creating'),
    pending: () => parent,
    recover(failedParent: Promise<SharedResponsesParent | undefined>, cause: SharedResponsesContextLost) {
      signal?.throwIfAborted();
      if (parent !== failedParent) return;
      if (rebuilt) {
        parent = Promise.resolve(fallback(cause));
        return;
      }
      rebuilt = true;
      parent = prepare('rebuilding', cause);
      // The current worker may exhaust its last attempt before awaiting the replacement.
      void parent.catch(() => {});
    },
  };
}
