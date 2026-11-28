export const MAX_DIAGRAM_CRITERION_ATTEMPTS = 3;

export function isDiagramModelUnavailable(cause: unknown): boolean {
  return cause instanceof Error && /\bmodel does not exist\b/i.test(cause.message);
}

export function waitForDiagramRetry(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const timeout = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, ms);
    function abort() {
      clearTimeout(timeout);
      reject(signal?.reason);
    }
    signal?.addEventListener('abort', abort, { once: true });
  });
}

/** Only retry failures that can plausibly recover without changing grading inputs. */
export function isRetryableDiagramFailure(cause: unknown): boolean {
  if (isDiagramModelUnavailable(cause)) return true;
  const message = cause instanceof Error ? cause.message : String(cause ?? '');
  const status = /(?:HTTP|status(?: code)?)\s*[:=]?\s*(\d{3})/i.exec(message)?.[1];
  if (status) {
    const code = Number(status);
    return [408, 425, 429].includes(code) || code >= 500;
  }
  return /failed to fetch|networkerror|load failed|connection reset|socket hang up|temporarily unavailable|délai.*dépass|timeout|json invalide|json tronqu|réponse json|réparation.*échou|inexploitable après la seconde tentative|réponse.*inexploitable/i.test(message);
}

/** Short bounded backoff gives a temporarily busy local inference server time to recover. */
export function diagramRetryDelayMs(nextAttempt: number): number {
  return nextAttempt <= 2 ? 250 : 750;
}

/** Probe serially so concurrent failures never fan out into concurrent cold starts. */
export async function checkDiagramModelWithBackoff(
  probe: () => Promise<void>, signal?: AbortSignal, recovery = false,
): Promise<void> {
  for (const delay of recovery ? [1000, 2000, 4000] : [0, 1000, 2000, 4000]) {
    if (delay) await waitForDiagramRetry(delay, signal);
    signal?.throwIfAborted();
    try {
      await probe();
      signal?.throwIfAborted();
      return;
    } catch (cause) {
      signal?.throwIfAborted();
      if (delay === 4000 || !isRetryableDiagramFailure(cause)) throw cause;
    }
  }
}
