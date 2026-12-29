import { useEffect, useId, useSyncExternalStore, useState } from 'react';
import { Button, Field, StatusNotice } from '../../../shared/ui/design-system/index.ts';
import { formatWhisperDuration, hasManifestWhisperLoop, localWhisperModels, whisperAudioFilename, MAX_AUDIO_BYTES, MAX_DICTATION_SECONDS, REFERENCE_DICTATION, type WhisperBackend, type WhisperModel, type WhisperRequest, type WhisperResponse } from '../../domain/localWhisperProbe.ts';

type ProbeState = {
  phase: 'idle' | 'preparing' | 'ready' | 'permission' | 'recording' | 'finishing' | 'audio-ready' | 'transcribing' | 'done' | 'error';
  message: string; model?: WhisperModel; backend?: WhisperBackend; offline?: boolean;
  startedAt?: number; preparationMs?: number; inferenceMs?: number; transcript?: string; audioUrl?: string;
};
const checkpointKey = 'companion:whisper-probe-checkpoint:v1';
type ProbeCheckpoint = { phase: ProbeState['phase']; model?: WhisperModel; backend?: WhisperBackend; time: number };
function previousCheckpoint(): ProbeCheckpoint | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(checkpointKey) || 'null') as ProbeCheckpoint | null;
    return saved && typeof saved.phase === 'string' && typeof saved.time === 'number' ? saved : undefined;
  } catch { return undefined; }
}
const previous = previousCheckpoint();
const phaseLabels: Partial<Record<ProbeState['phase'], string>> = { preparing: 'chargement du modèle', permission: 'autorisation du microphone', recording: 'enregistrement', finishing: 'finalisation audio', 'audio-ready': 'audio reçu', transcribing: 'transcription' };
let current: ProbeState = { phase: 'idle', message: previous && previous.phase in phaseLabels
  ? 'La page a été rouverte pendant le test. Dernière étape : ' + phaseLabels[previous.phase] + ' (' + (previous.backend ?? 'micro seul') + '). La cause du rechargement est inconnue ; aucun audio n’a été conservé.'
  : 'Choisissez un modèle et préparez-le en ligne une première fois.' };
function checkpoint() {
  try {
    // Diagnostic technique uniquement, ni audio, ni texte, ni nom d’élève.
    const { phase, model, backend } = current;
    localStorage.setItem(checkpointKey, JSON.stringify({ phase, model, backend, time: Date.now() }));
  } catch { /* Storage can be unavailable or evicted. */ }
}
const listeners = new Set<() => void>();
const snapshot = () => current;
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
function set(patch: Partial<ProbeState>) { const before = current.phase; current = { ...current, ...patch }; if (current.phase !== before) checkpoint(); listeners.forEach(listener => listener()); }
let worker: Worker | undefined;
let recorder: MediaRecorder | undefined;
let stream: MediaStream | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let generation = 0;
let storedAudio: Blob | undefined;
function releaseAudio() { if (current.audioUrl) URL.revokeObjectURL(current.audioUrl); storedAudio = undefined; }
function cleanCapture() {
  clearTimeout(timer);
  timer = undefined;
  const capture = recorder;
  recorder = undefined;
  if (capture) {
    capture.onstop = null;
    capture.onerror = null;
    capture.ondataavailable = null;
    if (capture.state !== 'inactive') { try { capture.stop(); } catch { /* Already stopping. */ } }
  }
  stream?.getTracks().forEach(track => track.stop());
  stream = undefined;
}
function stopCapture() {
  if (current.phase !== 'recording' || recorder?.state !== 'recording') return;
  clearTimeout(timer);
  set({ phase: 'finishing', message: 'Finalisation du fichier audio…' });
  // Wait for the final dataavailable/stop events before stopping the tracks.
  try { recorder.stop(); } catch { fail('Le microphone ne peut pas terminer l’enregistrement.'); return; }
  timer = setTimeout(() => fail('Le navigateur n’a pas finalisé l’audio.'), 5000);
}
function reset(message = 'Test arrêté. Préparez le modèle pour recommencer.') {
  generation++;
  worker?.terminate();
  worker = undefined;
  cleanCapture();
  releaseAudio();
  current = { phase: 'idle', message };
  checkpoint();
  listeners.forEach(listener => listener());
}
function fail(message: string) { cleanCapture(); set({ phase: 'error', message }); }
function post(request: WhisperRequest, transfer: Transferable[] = []) { worker?.postMessage(request, transfer); }
function prepare(model: WhisperModel, backend: WhisperBackend, offline: boolean, audio?: Blob) {
  // Retain a selected fictitious clip in memory only during explicit transcription.
  reset();
  const id = generation;
  if (audio) { storedAudio = audio; set({ audioUrl: URL.createObjectURL(audio) }); }
  set({ phase: 'preparing', startedAt: Date.now(), model, backend, offline, message: offline ? 'Rechargement du cache local…' : 'Chargement du modèle et du moteur…' });
  try {
    worker = new Worker(new URL('./localWhisper.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<WhisperResponse>) => {
      if (generation !== id) return;
      const result = event.data;
      if (result.kind === 'progress') set({ message: result.message });
      else if (result.kind === 'prepared') {
        set({ phase: 'ready', preparationMs: result.elapsed, message: 'Modèle chargé. Enregistrez une dictée fictive.' });
        if (audio) void transcribe(audio, id);
      }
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
  storedAudio = blob;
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
async function record(model: WhisperModel, backend: WhisperBackend) {
  if (['preparing', 'permission', 'recording', 'finishing', 'transcribing'].includes(current.phase)) return;
  const offline = current.offline ?? !navigator.onLine;
  // The actual iPhone test successfully completed this CPU path. Keep its
  // one-action transcription when the selected WASM model is already ready.
  // WebGPU and microphone-only tests isolate capture from model lifetime.
  const reuseCpu = Boolean(worker && current.backend === 'wasm' && backend === 'wasm' &&
    current.model === model && !localWhisperModels[model].experimental && ['ready', 'done'].includes(current.phase));
  if (reuseCpu) {
    releaseAudio();
    set({ audioUrl: undefined, transcript: undefined, inferenceMs: undefined });
  } else {
    reset();
    set({ model, backend, offline, preparationMs: undefined });
  }
  const id = generation;
  set({ phase: 'permission', startedAt: Date.now(), message: 'Autorisez le microphone…' });
  try {
    const acquired = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (id !== generation) { acquired.getTracks().forEach(track => track.stop()); return; }
    stream = acquired;
    const mimeType = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(type => MediaRecorder.isTypeSupported?.(type));
    const capture = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    recorder = capture;
    const chunks: Blob[] = [];
    capture.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    capture.onstop = () => {
      if (id !== generation) return;
      const blob = new Blob(chunks, { type: capture.mimeType });
      cleanCapture();
      if (!blob.size || blob.size > MAX_AUDIO_BYTES) { fail('Enregistrement vide ou trop volumineux.'); return; }
      if (reuseCpu) { void transcribe(blob, id); return; }
      storedAudio = blob;
      set({ phase: 'audio-ready', audioUrl: URL.createObjectURL(blob), message: 'Audio reçu. Le microphone est arrêté ; lancez la transcription séparément.' });
    };
    capture.onerror = () => { if (id === generation) fail('Le microphone a interrompu l’enregistrement.'); };
    capture.start(500);
    timer = setTimeout(stopCapture, MAX_DICTATION_SECONDS * 1000);
    set({ phase: 'recording', startedAt: Date.now(), message: 'Écoute en cours (30 s maximum)…' });
  } catch (error) { if (id === generation) fail(error instanceof Error ? error.message : 'Microphone indisponible.'); }
}

export function LocalWhisperProbe() {
  const state = useSyncExternalStore(subscribe, snapshot);
  const [model, setModel] = useState<WhisperModel>(previous?.model === 'base' ? 'base' : 'tiny');
  const gpu = typeof navigator.gpu !== 'undefined';
  const [backend, setBackend] = useState<WhisperBackend>('wasm');
  const modelId = useId();
  const backendId = useId();
  const busy = ['preparing', 'permission', 'recording', 'finishing', 'transcribing'].includes(state.phase);
  const ready = state.phase === 'ready' || state.phase === 'done';
  const suspicious = state.transcript !== undefined && hasManifestWhisperLoop(state.transcript);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!busy || !state.startedAt) return;
    const start = state.startedAt;
    const interval = setInterval(() => setElapsed(Date.now() - start), 500);
    return () => clearInterval(interval);
  }, [busy, state.startedAt]);
  return <details open={previous && previous.phase in phaseLabels ? true : undefined}>
    <summary>POC : dictée Whisper sur le téléphone</summary>
    <p>Transcription sur cet appareil, sans Mac ni service d’IA distant. Utilisez uniquement des dictées fictives. Les modèles et le moteur sont téléchargés pour ce test.</p>
    <p>WebGPU : {gpu ? 'détecté' : 'non détecté'} · WASM : {typeof WebAssembly !== 'undefined' ? 'détecté' : 'non détecté'}. Le français est sélectionné ; le prompt de notation n’est pas appliqué par cette version de Whisper JS.</p>
    <Field label="Modèle" htmlFor={modelId}><select id={modelId} value={model} disabled={busy} onChange={event => { setModel(event.target.value as WhisperModel); setBackend('wasm'); }}>{Object.entries(localWhisperModels).map(([id, entry]) => <option key={id} value={id}>{entry.label}</option>)}</select></Field>
    <Field label="Moteur" htmlFor={backendId}><select id={backendId} value={backend} disabled={busy} onChange={event => setBackend(event.target.value as WhisperBackend)}><option value="webgpu" disabled={!gpu}>WebGPU</option><option value="wasm">WASM (CPU)</option></select></Field>
    {localWhisperModels[model].experimental && <StatusNotice tone="info">Modèle expérimental lourd : environ {localWhisperModels[model].downloadMb} Mo à télécharger au premier chargement, davantage en RAM. Safari peut interrompre ou recharger la page. Enregistrez d’abord le fichier fictif et exportez-le si vous voulez le garder après une interruption.</StatusNotice>}
    <Button disabled={busy} onClick={() => prepare(model, backend, false, storedAudio)}>Préparer en ligne</Button>{' '}
    <Button variant="secondary" disabled={busy} onClick={() => prepare(model, backend, true, storedAudio)}>Tester depuis le cache</Button>{' '}
    {busy && <Button variant="secondary" onClick={() => reset()}>Annuler le test</Button>}
    <StatusNotice tone={state.phase === 'error' ? 'error' : state.phase === 'done' || state.phase === 'audio-ready' ? 'success' : 'info'}>{state.message}</StatusNotice>
    {busy && <p>Durée de l’étape : {formatWhisperDuration(elapsed)}</p>}
    {state.preparationMs !== undefined && <p>Modèle {state.model}, moteur demandé {state.backend}, chargement : {formatWhisperDuration(state.preparationMs)}. Le cache reste susceptible d’être supprimé par iOS.</p>}
    <p>Taille indicative du modèle sélectionné au premier chargement : {localWhisperModels[model].downloadMb} Mo (poids quantifiés et moteur, hors métadonnées). La mémoire d’exécution peut être plus importante.</p>
    <p>Phrase de référence : « {REFERENCE_DICTATION} »</p>
    <p>Tiny/Base en WASM : après préparation, la dictée est transcrite automatiquement. WebGPU et modèles expérimentaux lourds : le modèle est libéré avant l’enregistrement pour isoler les ressources, puis vous lancez la transcription séparément. Vous pouvez aussi tester le microphone seul.</p>
    <Button disabled={busy} onClick={() => void record(model, backend)}>Enregistrer une dictée</Button>{' '}
    {state.phase === 'recording' && <Button onClick={stopCapture}>Terminer l’enregistrement</Button>}
    {!busy && state.audioUrl && state.phase !== 'done' && <Button onClick={() => { if (storedAudio) prepare(model, backend, state.offline ?? !navigator.onLine, storedAudio); }}>Transcrire l’audio</Button>}
    <Field label="Réutiliser un audio fictif" htmlFor={modelId + '-audio'}><input id={modelId + '-audio'} type="file" accept="audio/*,.wav,.m4a,.webm" disabled={!ready} onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = '';
      if (file && ready) void transcribe(file, generation);
    }} /></Field>
    {!busy && state.phase === 'done' && storedAudio && (model !== state.model || backend !== state.backend) && <Button variant="secondary" onClick={() => { if (storedAudio) prepare(model, backend, !navigator.onLine, storedAudio); }}>Comparer le même audio avec le modèle choisi</Button>}
    {state.transcript !== undefined && <p><strong>Transcription :</strong> {state.transcript || '(vide)'} · {formatWhisperDuration(state.inferenceMs ?? 0)}</p>}
    {suspicious && <div>
      <StatusNotice tone="error">Transcription non fiable : répétition anormale détectée. Le texte brut est conservé sans modification. Réécoutez l’audio avant de conclure.</StatusNotice>
      {state.model === 'tiny' && storedAudio && !busy && <Button variant="secondary" onClick={() => {
        const audio = storedAudio;
        setModel('base');
        setBackend('wasm');
        prepare('base', 'wasm', !navigator.onLine, audio);
      }}>Comparer avec Whisper Base (WASM)</Button>}
    </div>}
    {state.audioUrl && <div><audio controls src={state.audioUrl} /><p><a download={whisperAudioFilename(storedAudio?.type ?? '')} href={state.audioUrl}>Exporter cet audio localement</a></p></div>}
    {!busy && <Button variant="secondary" onClick={() => reset()}>Effacer le test et libérer le modèle</Button>}
    <p>Pour vérifier le fonctionnement hors ligne : après préparation, fermez la PWA, activez le mode avion et coupez le Wi-Fi. Rouvrez l’icône, choisissez le même modèle et moteur, cliquez « Tester depuis le cache », puis dictez une nouvelle phrase. Si « Transcrire l’audio » apparaît, cliquez dessus. Aucun transfert ni enregistrement automatique de notes.</p>
  </details>;
}
