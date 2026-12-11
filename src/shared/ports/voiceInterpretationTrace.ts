export type VoiceTraceOutcome =
  | 'pending' | 'validation-failed' | 'failed' | 'no-change' | 'proposal'
  | 'applied' | 'partially-applied' | 'copy-opened' | 'diagnostic-only' | 'rejected' | 'abandoned' | 'cancelled' | 'save-failed' | 'undone';
type Mode = 'normal' | 'force-lm';
type Source = 'microphone' | 'manual';
type Exchange = { payload: string; response: string | null; status: number | null; stage: 'pending' | 'received' | 'decoded' | 'failed' };
type Trace = {
  source: Source;
  mode: Mode;
  audio: { type: string; bytes: number; language: 'fr'; httpStatus: number | null; prompt?: string | null } | null;
  transcript: string | null;
  input: string | null;
  localRule: 'scores' | 'revision' | 'over-limit' | 'rejected' | null;
  exchange: Exchange | null;
  outcome: VoiceTraceOutcome;
  detail: string | null;
};
type State = { kind: 'off' } | { kind: 'armed'; mode: Mode } | { kind: 'trace'; trace: Trace };
type Observer = { response: (status: number, body?: string) => void; finish: (ok: boolean) => void };
export type VoiceTurnTrace = {
  forceLm: boolean;
  audio: (type: string, bytes: number) => void;
  whisperStatus: (status: number) => void;
  whisperPrompt?: (prompt: string | null) => void;
  transcript: (text: string) => void;
  input: (text: string) => void;
  localRule: (rule: NonNullable<Trace['localRule']>) => void;
  lmRequest: (payload: string) => Observer;
  outcome: (outcome: VoiceTraceOutcome, detail?: string) => void;
};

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
export function armVoiceInterpretationTrace(mode: Mode): void {
  active = null;
  publish({ kind: 'armed', mode });
}

/** One opted-in turn, isolated from the network history and never persisted. */
export function beginVoiceInterpretationTrace(source: Source, secrets: readonly string[]): VoiceTurnTrace | undefined {
  if (state.kind !== 'armed') return;
  const { mode } = state;
  const id = Symbol();
  active = id;
  const variants = [...new Set(secrets.map(secret => secret.trim()).filter(Boolean)
    .flatMap(secret => {
      const escaped = JSON.stringify(secret).slice(1, -1);
      const forms = [secret, escaped, JSON.stringify(escaped).slice(1, -1)];
      try { forms.push(encodeURIComponent(secret)); } catch { /* The raw token is still redacted. */ }
      return forms;
    }))]
    .sort((a, b) => b.length - a.length);
  const clean = (body: string) => {
    let safe = body.replace(/https?:\/\/[^\s"'<>\\]+/giu, '[adresse masquée]');
    for (const variant of variants) safe = safe.replaceAll(variant, '[masqué]');
    return safe.length > 100_000 ? safe.slice(0, 100_000) + '\n[Trace tronquée]' : safe;
  };
  publish({ kind: 'trace', trace: { source, mode, audio: null, transcript: null, input: null,
    localRule: null, exchange: null, outcome: 'pending', detail: null } });
  const update = (patch: Partial<Trace>) => {
    if (active === id && state.kind === 'trace' && (patch.outcome !== undefined || state.trace.outcome === 'pending')) {
      publish({ kind: 'trace', trace: { ...state.trace, ...patch } });
    }
  };
  const updateExchange = (patch: Partial<Exchange>) => {
    if (active === id && state.kind === 'trace' && state.trace.exchange) {
      update({ exchange: { ...state.trace.exchange, ...patch } });
    }
  };
  return {
    forceLm: mode === 'force-lm',
    audio: (type, bytes) => update({ audio: { type: clean(type), bytes, language: 'fr', httpStatus: null } }),
    whisperStatus: status => {
      if (active === id && state.kind === 'trace' && state.trace.audio) update({ audio: { ...state.trace.audio, httpStatus: status } });
    },
    whisperPrompt: prompt => {
      if (active === id && state.kind === 'trace' && state.trace.audio) {
        update({ audio: { ...state.trace.audio, prompt: prompt === null ? null : clean(prompt) } });
      }
    },
    transcript: value => update({ transcript: clean(value) }),
    input: value => update({ input: clean(value) }),
    localRule: localRule => update({ localRule }),
    lmRequest(payload) {
      update({ exchange: { payload: clean(payload), response: null, status: null, stage: 'pending' } });
      return {
        response: (status, body) => updateExchange({ status, ...(body !== undefined ? { response: clean(body), stage: 'received' } : {}) }),
        finish: ok => updateExchange({ stage: ok ? 'decoded' : 'failed' }),
      };
    },
    outcome: (outcome, detail) => update({ outcome, detail: detail === undefined ? null : clean(detail) }),
  };
}
