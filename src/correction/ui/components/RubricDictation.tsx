import { useVoiceWarmup } from '../useVoiceWarmup.ts';
import { useLayoutEffect, useEffect, useEffectEvent, useRef, useState } from 'react';
import { Button } from '../../../shared/ui/design-system/index.ts';
import type { RubricCriterion } from '../../domain/rubric.ts';
import { applyRubricDictation } from '../../domain/rubricDictation.ts';
import type { VoiceDictationSettings, VoiceNotebookPort } from '../../ports/voiceNotebook.ts';
import { beginVoiceRecording, voiceRecordingLimit } from '../voiceRecording.ts';
import { VoiceWaveform } from '../VoiceWaveform.tsx';

export interface RubricVoice {
  voice: VoiceNotebookPort;
  settings: VoiceDictationSettings;
  onSettings: () => void;
}

type Recording = Awaited<ReturnType<typeof beginVoiceRecording>>;
type Attempt = {
  controller: AbortController;
  before: readonly RubricCriterion[];
  recording?: Recording;
  keyboard: boolean;
  finishing?: boolean;
};
type Change = { before: readonly RubricCriterion[]; after: RubricCriterion[] };
type Props = {
  config?: RubricVoice;
  criteria: readonly RubricCriterion[];
  disabled: boolean;
  onReplace: (next: RubricCriterion[]) => void;
  onBusy: (busy: boolean) => void;
};

export function RubricDictation({ config, criteria, disabled, onReplace, onBusy }: Props) {
  const active = useRef<Attempt | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [stage, setStage] = useState<'micro' | { stream: MediaStream; keyboard: boolean } | 'transcribing' | 'interpreting' | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [last, setLast] = useState<Change>();
  const settings = config?.settings;
  const ready = settings?.relay.trim() && settings.relayToken.trim() && settings.connection.endpoint.trim() &&
    settings.connection.model.trim() && config?.voice.interpretRubric;
  const warmup = useVoiceWarmup(config?.voice, ready && !disabled ? settings?.connection : undefined);
  const busy = stage !== null;

  useLayoutEffect(() => () => {
    active.current?.controller.abort();
    active.current = null;
  }, []);

  useLayoutEffect(() => {
    const attempt = active.current;
    if (attempt && (attempt.before !== criteria || disabled)) cancel(attempt);
  });

  useEffect(() => {
    if (!busy) return;
    const start = Date.now();
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 250);
    return () => clearInterval(timer);
  }, [busy]);

  function end(attempt: Attempt, message = '', failure = '') {
    if (active.current !== attempt) return;
    active.current = null;
    attempt.controller.abort();
    setStage(null);
    onBusy(false);
    setNotice(message);
    setError(failure);
  }

  function cancel(attempt: Attempt) {
    end(attempt, 'Dictée annulée. Barème inchangé.');
  }

  async function finish(attempt: Attempt) {
    if (active.current !== attempt || attempt.finishing) return;
    if (!attempt.recording || !config?.voice.interpretRubric || !settings) return cancel(attempt);
    attempt.finishing = true;
    const { signal } = attempt.controller;
    try {
      setStage('transcribing');
      const audio = await attempt.recording.finish();
      signal.throwIfAborted();
      const text = await config.voice.transcribe(audio, settings.relay, settings.relayToken, signal);
      signal.throwIfAborted();
      setStage('interpreting');
      const response = await config.voice.interpretRubric(attempt.before, text, settings.connection, signal);
      signal.throwIfAborted();
      const after = applyRubricDictation(attempt.before, text, response, () => `criterion-${crypto.randomUUID()}`);
      setLast({ before: attempt.before, after });
      onReplace(after);
      end(attempt, 'Barème mis à jour.');
    } catch (cause) {
      end(attempt, '', cause instanceof Error ? cause.message : 'Dictée impossible. Réessayez.');
    }
  }

  async function start(keyboard: boolean) {
    if (!ready || active.current || disabled) return;
    warmup.start();
    const attempt: Attempt = { controller: new AbortController(), before: criteria, keyboard };
    active.current = attempt;
    setError('');
    setNotice('');
    setElapsed(0);
    setStage('micro');
    onBusy(true);
    try {
      attempt.recording = await beginVoiceRecording(attempt.controller.signal, () => void finish(attempt),
        () => end(attempt, '', 'Enregistrement interrompu. Réessayez.'));
      if (active.current === attempt) setStage({ stream: attempt.recording.stream, keyboard });
    } catch {
      end(attempt, '', 'Micro indisponible. Vérifiez son autorisation et réessayez.');
    }
  }

  const shortcut = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === 'Escape' && active.current) return cancel(active.current);
    if (!ready || disabled || event.defaultPrevented || event.code !== 'Space' || event.isComposing ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const target = event.target;
    // The untouched placeholder accepts the shortcut. Spaces inside a title remain ordinary text.
    if (target !== document.body && target !== button.current &&
        !(target instanceof HTMLInputElement && target.matches('[data-empty-rubric]') && !target.value)) return;
    if (document.querySelector('[aria-modal="true"],dialog[open]')) return;
    event.preventDefault();
    if (!event.repeat) void start(true);
  });
  const release = useEffectEvent((event: KeyboardEvent | FocusEvent) => {
    const attempt = active.current;
    if (!attempt || attempt.finishing) return;
    if (event.type === 'blur') cancel(attempt);
    else if ('code' in event && event.code === 'Space' && attempt.keyboard) void finish(attempt);
  });
  useEffect(() => {
    const down = (event: KeyboardEvent) => shortcut(event);
    const up = (event: KeyboardEvent | FocusEvent) => release(event);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', up);
    };
  }, []);

  if (!config?.voice.interpretRubric) return null;
  if (!ready) return <Button variant="quiet" disabled={disabled} onClick={config.onSettings}>Configurer la dictée</Button>;
  const recording = typeof stage === 'object' ? stage : null;
  const undo = last?.after === criteria ? last : null;
  return <>
    <Button ref={button} variant="outline" aria-keyshortcuts="Space"
      disabled={disabled || (busy && !recording)}
      onClick={event => {
        if (event.detail > 1) return;
        if (active.current) void finish(active.current);
        else void start(false);
      }}>
      {stage === 'micro' ? 'Ouverture du micro…' : recording ? 'Terminer la dictée' :
        stage === 'transcribing' ? 'Transcription…' : stage === 'interpreting' ? (warmup.loading ? 'Préparation du modèle…' : 'Lecture du barème…') : 'Dicter le barème'}
    </Button>
    {busy ? <>
      {recording && <VoiceWaveform stream={recording.stream} />}
      <span role="status">{recording?.keyboard && 'Relâchez Espace · '}{elapsed} s{recording && ` / ${voiceRecordingLimit} s`}</span>
      <Button variant="quiet" onClick={() => active.current && cancel(active.current)}>Arrêter</Button>
    </> : <>
      {!error && <span role="status">{notice && (undo || !last) ? notice : 'Maintenez Espace pour dicter'}</span>}
      {error && <span role="alert">{error}</span>}
      {undo && <Button variant="quiet" disabled={disabled} onClick={() => {
        onReplace([...undo.before]);
        setLast(undefined);
        setError('');
        setNotice('Dernière dictée annulée.');
      }}>Annuler la dernière dictée</Button>}
    </>}
  </>;
}
