type TraceStage = 'pending' | 'received' | 'decoded' | 'failed';
type Trace = { payload: string; response: string | null; status: number | null; stage: TraceStage };
type State = { kind: 'off' | 'armed' } | { kind: 'trace'; trace: Trace };
type Observer = { response: (status: number, body?: string) => void; finish: (ok: boolean) => void };

let state: State = { kind: 'off' };
let active: symbol | null = null;
const listeners = new Set<() => void>();

function publish(next: State) {
  state = next;
  for (const listener of listeners) listener();
}
export const readVoiceInterpretationTrace = () => state;
export const subscribeVoiceInterpretationTrace = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export function clearVoiceInterpretationTrace(): void {
  active = null;
  publish({ kind: 'off' });
}
export function armVoiceInterpretationTrace(): void {
  active = null;
  publish({ kind: 'armed' });
}
export const voiceInterpretationTraceArmed = () => state.kind === 'armed';

/**
 * One explicitly requested capture, held only in this page's memory. Its values
 * never reach the regular network archive/export. No URLs, headers or audio.
 */
export function beginVoiceInterpretationTrace(payload: string, token: string): Observer | undefined {
  if (!voiceInterpretationTraceArmed()) return;
  const id = Symbol();
  active = id;
  const clean = (body: string) => {
    const sensitive = token.trim();
    const escaped = JSON.stringify(sensitive).slice(1, -1);
    const safe = sensitive ? body.replaceAll(sensitive, '[masqué]').replaceAll(escaped, '[masqué]') : body;
    return safe.length > 100_000 ? safe.slice(0, 100_000) + '\n[Trace tronquée]' : safe;
  };
  publish({ kind: 'trace', trace: { payload: clean(payload), response: null, status: null, stage: 'pending' } });
  const update = (patch: Partial<Trace>) => {
    if (active === id && state.kind === 'trace') publish({ kind: 'trace', trace: { ...state.trace, ...patch } });
  };
  return {
    response: (status, body) => update({ status, ...(body !== undefined ? { response: clean(body), stage: 'received' } : {}) }),
    finish: ok => update({ stage: ok ? 'decoded' : 'failed' }),
  };
}
