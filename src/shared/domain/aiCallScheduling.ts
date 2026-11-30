export type AiCallScheduling = 'continuous' | 'synchronized-waves';

export type AiCallKind = 'readiness' | 'parent' | 'decision' | 'generation' | 'fallback' | 'zoom' | 'repair' | 'retry';

export interface AiCallScope {
  criterionId: string;
  subcriterionId?: string;
  criterionPosition: number;
  subcriterionPosition?: number;
}

export interface AiCallMetadata {
  kind: AiCallKind;
  continuation?: boolean;
  contextId?: string;
  attempt?: number;
  images?: number;
}

export interface AiCallTiming {
  httpStatus?: number;
  providerStatus?: string;
  ttftMs?: number;
  prefillMs?: number;
  generationMs?: number;
  observedOutputSpanMs?: number;
  inputTokens?: number;
  cachedTokens?: number;
  outputTokens?: number;
  interruptionMs?: number[];
}

export type ScheduleAiCall = <T>(metadata: AiCallMetadata, run: (timing: AiCallTiming) => Promise<T>) => Promise<T>;

function measuredOutcome(timing: AiCallTiming): 'completed' | 'failed' {
  return (timing.httpStatus ?? 0) >= 400 || timing.providerStatus === 'failed' ? 'failed' : 'completed';
}

export interface ScheduledAiCall extends AiCallMetadata, AiCallTiming {
  scope?: AiCallScope;
  enqueuedAt: number;
  startedAt?: number;
  finishedAt?: number;
  outcome?: 'completed' | 'failed' | 'cancelled';
}

export interface AiWave {
  number: number;
  startedAt: number;
  finishedAt?: number;
  requested: number;
  capacity: number;
  calls: ScheduledAiCall[];
  effective: number;
  unusedSlots: number;
  barrierWaitMs?: number;
  errors?: number;
  continuations?: number;
  retries?: number;
}

/** Shares the per-call measurements with the continuous reference. */
export function observeAiCalls(signal: AbortSignal | undefined, report: (call: ScheduledAiCall) => void,
  scope?: AiCallScope): ScheduleAiCall {
  let dispatched = false;
  return async (metadata, run) => {
    signal?.throwIfAborted();
    const startedAt = Date.now();
    const timing: AiCallTiming = {};
    let outcome: ScheduledAiCall['outcome'] = 'completed';
    const continuation = dispatched;
    dispatched = true;
    try {
      return await run(timing);
    } catch (cause) {
      outcome = 'failed';
      throw cause;
    } finally {
      try {
        report({ ...metadata, ...timing, scope, continuation, enqueuedAt: startedAt, startedAt, finishedAt: Date.now(),
          outcome: signal?.aborted ? 'cancelled' : outcome === 'failed' ? outcome : measuredOutcome(timing) });
      } catch { /* Diagnostics do not control the provider. */ }
    }
  };
}

interface QueuedCall {
  diagnostic: ScheduledAiCall;
  start: () => Promise<void>;
  reject: (cause: unknown) => void;
}

interface Pipeline {
  scope: AiCallScope;
  next?: QueuedCall;
  done?: boolean;
  dispatched?: boolean;
}

/** Each pipeline may suspend between provider calls. The wave owns only the
 * admitted calls, never the promises for whole pipeline lifetimes. */
export function createAiWaveScheduler(
  capacity: number, requested: number, signal?: AbortSignal, report?: (wave: AiWave) => void,
  inspectionCapacity = capacity,
) {
  let number = 0;
  let wake: (() => void) | undefined;
  const notify = () => wake?.();
  const controls: QueuedCall[] = [];
  let stopped: { cause: unknown } | undefined;
  const wait = () => new Promise<void>(resolve => { wake = resolve; });

  const enqueue = (accept: (call: QueuedCall) => void, scope?: AiCallScope): ScheduleAiCall =>
    (metadata, run) => new Promise((resolve, reject) => {
      signal?.throwIfAborted();
      if (stopped) throw stopped.cause;
      const diagnostic: ScheduledAiCall = { ...metadata, scope, enqueuedAt: Date.now() };
      accept({
        diagnostic, reject,
        async start() {
          diagnostic.startedAt = Date.now();
          try {
            signal?.throwIfAborted();
            const timing: AiCallTiming = {};
            try {
              const result = await run(timing);
              diagnostic.outcome = signal?.aborted ? 'cancelled' : measuredOutcome(timing);
              resolve(result);
            } finally { Object.assign(diagnostic, timing); }
          } catch (cause) {
            diagnostic.outcome = signal?.aborted ? 'cancelled' : 'failed';
            reject(cause);
          } finally {
            diagnostic.finishedAt = Date.now();
          }
        },
      });
      notify();
    });

  const control = enqueue(call => controls.push(call));
  const emit = (wave: AiWave) => {
    try { report?.({ ...wave, calls: wave.calls.map(call => ({ ...call })) }); }
    catch { /* Diagnostics do not control the provider. */ }
  };
  async function runWave(calls: QueuedCall[], limit: number) {
    const wave: AiWave = { number: ++number, requested, capacity: limit, startedAt: Date.now(),
      calls: calls.map(call => call.diagnostic),
      effective: calls.length, unusedSlots: limit - calls.length };
    emit(wave);
    await Promise.all(calls.map(call => call.start()));
    wave.finishedAt = Date.now();
    const ended = wave.calls.flatMap(call => call.finishedAt ?? []);
    wave.barrierWaitMs = ended.length ? Math.max(...ended) - Math.min(...ended) : 0;
    wave.errors = wave.calls.filter(call => call.outcome === 'failed').length;
    wave.continuations = wave.calls.filter(call => call.continuation).length;
    wave.retries = wave.calls.filter(call => call.kind === 'retry').length;
    emit(wave);
  }

  return {
    control,
    async run(scopes: readonly AiCallScope[], visit: (index: number, schedule: ScheduleAiCall) => Promise<void>, limit = capacity) {
      const pipelines: Pipeline[] = [];
      const active: Promise<void>[] = [];
      let next = 0;
      signal?.addEventListener('abort', notify);
      const launch = () => {
        const index = next++;
        const scope = scopes[index]!;
        const pipeline: Pipeline = { scope };
        pipelines.push(pipeline);
        const schedule = enqueue(call => {
          if (pipeline.next) throw new Error('Un appel est déjà en attente pour ce sous-critère.');
          call.diagnostic.continuation = pipeline.dispatched === true;
          pipeline.next = call;
        }, scope);
        active.push(Promise.resolve().then(() => visit(index, schedule))
          .catch(cause => { stopped ??= { cause }; })
          .finally(() => { pipeline.done = true; notify(); }));
      };
      try {
        for (;;) {
          signal?.throwIfAborted();
          if (stopped) throw stopped.cause;
          // Context creation and readiness can unblock several waiting leaves.
          if (controls.length) {
            await runWave(controls.splice(0, limit), limit);
            continue;
          }
          // Await the next dependency outcome for the previously admitted
          // units, so a ready continuation cannot be overtaken by a new leaf.
          if (pipelines.some(unit => !unit.done && !unit.next)) {
            await wait();
            continue;
          }
          let inspections = 0;
          const ready = pipelines.filter(unit => unit.next &&
            (unit.next.diagnostic.kind !== 'zoom' || inspections++ < inspectionCapacity));
          const fill = Math.min(limit - ready.length, scopes.length - next);
          if (fill > 0) {
            for (let count = 0; count < fill; count++) launch();
            continue;
          }
          if (!ready.length) break;
          const calls = ready.slice(0, limit).map(unit => {
            const call = unit.next!;
            unit.next = undefined;
            unit.dispatched = true;
            return call;
          });
          await runWave(calls, limit);
        }
      } catch (cause) {
        stopped ??= { cause };
        for (const unit of pipelines) unit.next?.reject(cause);
        for (const call of controls.splice(0)) call.reject(cause);
        throw cause;
      } finally {
        signal?.removeEventListener('abort', notify);
        wake = undefined;
        await Promise.all(active);
      }
    },
  };
}
