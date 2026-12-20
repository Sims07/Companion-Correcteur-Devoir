const MODEL_INACTIVITY_LIMIT_MS = 20 * 60_000;

export class ModelUnresponsiveError extends Error {}

export async function withModelInactivityTimeout<T>(
  controller: AbortController,
  execute: (markActivity: () => void) => Promise<T>,
): Promise<T> {
  if (controller.signal.aborted) throw new DOMException('Traitement interrompu.', 'AbortError');
  let finished = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let rejectTimeout!: (error: Error) => void;
  const timeout = new Promise<never>((_resolve, reject) => { rejectTimeout = reject; });
  let rejectCancellation!: (error: Error) => void;
  const cancellation = new Promise<never>((_resolve, reject) => { rejectCancellation = reject; });
  const onAbort = () => rejectCancellation(new DOMException('Traitement interrompu.', 'AbortError'));
  controller.signal.addEventListener('abort', onAbort, { once: true });
  const markActivity = () => {
    if (finished || controller.signal.aborted) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      // Reject before aborting so the service distinguishes inactivity from a
      // deliberate stop and exposes a retry instead of re-queuing silently.
      rejectTimeout(new ModelUnresponsiveError('Le modèle IA ne répond plus. Vous pouvez relancer la correction.'));
      controller.abort();
    }, MODEL_INACTIVITY_LIMIT_MS);
  };
  markActivity();
  try {
    return await Promise.race([execute(markActivity), timeout, cancellation]);
  } finally {
    finished = true;
    if (timer) clearTimeout(timer);
    controller.signal.removeEventListener('abort', onAbort);
  }
}
