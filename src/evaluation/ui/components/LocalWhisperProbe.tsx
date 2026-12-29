import { useEffect, useId, useSyncExternalStore, useState } from 'react';
import { Button, Field, StatusNotice } from '../../../shared/ui/design-system/index.ts';
import { formatWhisperDuration, MAX_AUDIO_BYTES, MAX_DICTATION_SECONDS, REFERENCE_DICTATION, type WhisperBackend, type WhisperModel, type WhisperRequest, type WhisperResponse } from '../../domain/localWhisperProbe.ts';

type ProbeState = {
  phase: 'idle' | 'preparing' | 'ready' | 'permission' | 'recording' | 'transcribing' | 'done' | 'error';
  message: string; model?: WhisperModel; backend?: WhisperBackend; offline?: boolean;
  startedAt?: number; preparationMs?: number; inferenceMs?: number; transcript?: string; audioUrl?: string;
};
let current: ProbeState = { phase: 'idle', message: 'Choisissez un modèle et préparez-le en ligne une première fois.' };
const listeners = new Set<() => void>();
const snapshot = () => current;
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
function set(patch: Partial<ProbeState>) { current = { ...current, ...patch }; listeners.forEach(listener => listener()); }
let worker: Worker | undefined;
let recorder: MediaRecorder | undefined;
let stream: MediaStream | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let generation = 0;
function releaseAudio() { if (current.audioUrl) URL.revokeObjectURL(current.audioUrl); }
function stopCapture() {
  clearTimeout(timer);
  timer = undefined;
  if (recorder?.state === 'recording') recorder.stop();
  recorder = undefined;
  stream?.getTracks().forEach(track => track.stop());
  stream = undefined;
}
function reset(message = 'Test arrêté. Préparez le modèle pour recommencer.') {
  generation++;
  worker?.terminate();
  worker = undefined;
  stopCapture();
  releaseAudio();
  current = { phase: 'idle', message };
  listeners.forEach(listener => listener());
}
function fail(message: string) { stopCapture(); set({ phase: 'error', message }); }
function post(request: WhisperRequest, transfer: Transferable[] = []) { worker?.postMessage(request, transfer); }
function prepare(model: WhisperModel, backend: WhisperBackend, offline: boolean) {
  reset();
  const id = generation;
  set({ phase: 'preparing', startedAt: Date.now(), model, backend, offline, message: offline ? 'Rechargement du cache local…' : 'Chargement du modèle et du moteur…' });
  try {
    worker = new Worker(new URL('./localWhisper.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<WhisperResponse>) => {
      if (generation !== id) return;
      const result = event.data;
      if (result.kind === 'progress') set({ message: result.message });
      else if (result.kind === 'prepared') set({ phase: 'ready', preparationMs: result.elapsed, message: 'Modèle chargé. Enregistrez une dictée fictive.' });
      else if (result.kind === 'transcript') set({ phase: 'done', transcript: result.text, inferenceMs: result.elapsed, message: 'Transcription locale terminée. Aucune note enregistrée.' });
      else fail(result.message);
    };
    worker.onerror = event => { if (id === generation) fail(event.message || 'Échec du moteur local.'); };
    post({ kind: 'prepare', model, backend, offline });
  } catch (error) { fail(error instanceof Error ? error.message : 'Impossible de charger le moteur.'); }
}
async function transcribe(blob: Blob, id: number) {
  if (id !== generation) return;
  if (!blob.size || blob.size > MAX_AUDIO_BYTES) { fail('Enregistrement vide ou trop volumineux.'); return; }
  releaseAudio();
  set({ phase: 'transcribing', startedAt: Date.now(), message: 'Décodage de l’audio et transcription…', transcript: undefined, inferenceMs: undefined, audioUrl: URL.createObjectURL(blob) });
  let context: AudioContext | undefined;
  try {
    context = new AudioContext();
    const buffer = await context.decodeAudioData(await blob.arrayBuffer());
    if (buffer.duration > MAX_DICTATION_SECONDS + 1) throw new Error('La dictée dépasse 30 secondes.');
    const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(buffer.duration * 16000)), 16000);
    const source = offline.createBufferSource();
    source.buffer = buffer;
    source.connect(offline.destination);
    source.start();
    const rendered = await offline.startRendering();
    if (id !== generation) return;
    const audio = new Float32Array(rendered.getChannelData(0));
    post({ kind: 'transcribe', audio }, [audio.buffer]);
  } catch (error) {
    if (id === generation) fail(error instanceof Error ? error.message : 'Impossible de décoder cet audio.');
  } finally { await context?.close().catch(() => undefined); }
}
async function record() {
  if (!worker || !['ready', 'done', 'error'].includes(current.phase)) return;
  const id = generation;
  set({ phase: 'permission', startedAt: Date.now(), message: 'Autorisez le microphone…' });
  try {
    const acquired = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (id !== generation) { acquired.getTracks().forEach(track => track.stop()); return; }
    stream = acquired;
    const capture = new MediaRecorder(stream);
    recorder = capture;
    const chunks: Blob[] = [];
    capture.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    capture.onstop = () => {
      if (id === generation) void transcribe(new Blob(chunks, { type: capture.mimeType }), id);
    };
    capture.onerror = () => { if (id === generation) fail('Le microphone a interrompu l’enregistrement.'); };
    capture.start();
    timer = setTimeout(stopCapture, MAX_DICTATION_SECONDS * 1000);
    set({ phase: 'recording', startedAt: Date.now(), message: 'Écoute en cours (30 s maximum)…' });
  } catch (error) { if (id === generation) fail(error instanceof Error ? error.message : 'Microphone indisponible.'); }
}

export function LocalWhisperProbe() {
  const state = useSyncExternalStore(subscribe, snapshot);
  const [model, setModel] = useState<WhisperModel>('tiny');
  const gpu = typeof navigator.gpu !== 'undefined';
  const [backend, setBackend] = useState<WhisperBackend>(gpu ? 'webgpu' : 'wasm');
  const modelId = useId();
  const backendId = useId();
  const busy = ['preparing', 'permission', 'recording', 'transcribing'].includes(state.phase);
  const ready = state.phase === 'ready' || state.phase === 'done';
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!busy || !state.startedAt) return;
    const start = state.startedAt;
    const interval = setInterval(() => setElapsed(Date.now() - start), 500);
    return () => clearInterval(interval);
  }, [busy, state.startedAt]);
  return <details>
    <summary>POC : dictée Whisper sur le téléphone</summary>
    <p>Transcription sur cet appareil, sans Mac ni service d’IA distant. Utilisez uniquement des dictées fictives. Les modèles et le moteur sont téléchargés pour ce test.</p>
    <p>WebGPU : {gpu ? 'détecté' : 'non détecté'} · WASM : {typeof WebAssembly !== 'undefined' ? 'détecté' : 'non détecté'}. Le français est sélectionné ; le prompt de notation n’est pas appliqué par cette version de Whisper JS.</p>
    <Field label="Modèle" htmlFor={modelId}><select id={modelId} value={model} disabled={busy} onChange={event => setModel(event.target.value as WhisperModel)}><option value="tiny">Whisper Tiny multilingue (léger)</option><option value="base">Whisper Base multilingue</option></select></Field>
    <Field label="Moteur" htmlFor={backendId}><select id={backendId} value={backend} disabled={busy} onChange={event => setBackend(event.target.value as WhisperBackend)}><option value="webgpu" disabled={!gpu}>WebGPU</option><option value="wasm">WASM (CPU)</option></select></Field>
    <Button disabled={busy} onClick={() => prepare(model, backend, false)}>Préparer en ligne</Button>{' '}
    <Button variant="secondary" disabled={busy} onClick={() => prepare(model, backend, true)}>Tester depuis le cache</Button>{' '}
    {busy && <Button variant="secondary" onClick={() => reset()}>Annuler le test</Button>}
    <StatusNotice tone={state.phase === 'error' ? 'error' : state.phase === 'done' ? 'success' : 'info'}>{state.message}</StatusNotice>
    {busy && <p>Durée de l’étape : {formatWhisperDuration(elapsed)}</p>}
    {state.preparationMs !== undefined && <p>Modèle {state.model}, moteur demandé {state.backend}, chargement : {formatWhisperDuration(state.preparationMs)}. Le cache reste susceptible d’être supprimé par iOS.</p>}
    <p>Taille indicative au premier chargement : Tiny environ 70 Mo, Base environ 110 Mo (poids quantifiés et moteur, hors métadonnées). La mémoire d’exécution peut être plus importante.</p>
    <p>Phrase de référence : « {REFERENCE_DICTATION} »</p>
    <Button disabled={!ready} onClick={() => void record()}>Enregistrer une dictée</Button>{' '}
    {state.phase === 'recording' && <Button onClick={stopCapture}>Terminer l’enregistrement</Button>}
    <Field label="Réutiliser un audio fictif" htmlFor={modelId + '-audio'}><input id={modelId + '-audio'} type="file" accept="audio/*,.wav,.m4a,.webm" disabled={!ready} onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = '';
      if (file && ready) void transcribe(file, generation);
    }} /></Field>
    {state.transcript !== undefined && <p><strong>Transcription :</strong> {state.transcript || '(vide)'} · {formatWhisperDuration(state.inferenceMs ?? 0)}</p>}
    {state.audioUrl && <div><audio controls src={state.audioUrl} /><p><a download="dictee-fictive" href={state.audioUrl}>Exporter cet audio localement</a></p></div>}
    {!busy && <Button variant="secondary" onClick={() => reset()}>Effacer le test et libérer le modèle</Button>}
    <p>Pour vérifier le fonctionnement hors ligne : après préparation, fermez la PWA, activez le mode avion et coupez le Wi-Fi. Rouvrez l’icône, choisissez le même modèle et moteur, cliquez « Tester depuis le cache », puis dictez une nouvelle phrase. Aucun transfert ni enregistrement automatique de notes.</p>
  </details>;
}
