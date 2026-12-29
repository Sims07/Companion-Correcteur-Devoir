import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { Button, DesignSystemSelect, Field, StatusNotice } from '../../../shared/ui/design-system/index.ts';
import { compareGradeFixture, type GradeResult } from '../../domain/localJsonProbe.ts';
import { APPLE_AUDIO_PREFIX, APPLE_AUDIO_PROMPT_TEMPLATE, APPLE_AUDIO_SESSION_TTL_MS, APPLE_AUDIO_SHORTCUT_NAME, appleAudioFixtures, buildAppleAudioShortcutUrl, createAppleAudioMarker, parseAppleAudioSession, validateAppleAudioResult, type AppleAudioSession } from '../../domain/appleAudioProbe.ts';

const SESSION_KEY = 'compagnon.apple-audio-poc.session.v1';
type State = { phase: 'idle' | 'waiting' | 'reading' | 'done' | 'error'; fixture: number; message: string; session?: AppleAudioSession; result?: GradeResult; elapsedMs?: number };
function restore(): State {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    const session = raw ? parseAppleAudioSession(raw, Date.now()) : undefined;
    if (session) return { phase: 'waiting', fixture: session.fixture, session, message: 'En attente du raccourci. Après la notification, récupérez le JSON.' };
    sessionStorage.removeItem(SESSION_KEY);
  } catch { /* Session storage may not be available. No grade is persisted. */ }
  return { phase: 'idle', fixture: 0, message: 'Sélectionnez un cas fictif puis dictez-le dans Raccourcis.' };
}
let state = restore();
const listeners = new Set<() => void>();
const snapshot = () => state;
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
function patch(changes: Partial<State>) {
  state = { ...state, ...changes };
  for (const listener of listeners) listener();
}
function persist(session?: AppleAudioSession) {
  try {
    if (session) sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch { /* The in-memory state remains usable. */ }
}
function cancel(message = 'Test annulé. Une réponse tardive sera refusée.') {
  persist();
  patch({ phase: 'idle', session: undefined, result: undefined, elapsedMs: undefined, message });
}
function launch(onBeforeLaunch: () => void) {
  if (state.session) return;
  try {
    const session = { marker: createAppleAudioMarker(), fixture: state.fixture, startedAt: Date.now() };
    onBeforeLaunch();
    persist(session);
    patch({ phase: 'waiting', session, result: undefined, elapsedMs: undefined, message: 'Raccourci lancé. Dictez, puis attendez sa notification avant de récupérer le JSON.' });
    // The marker is the only input. Never touch the clipboard on launch.
    window.location.assign(buildAppleAudioShortcutUrl(session.marker));
  } catch {
    if (state.session) patch({ message: 'Si le raccourci ne s’est pas ouvert, utilisez le lien ci-dessous.' });
    else patch({ phase: 'error', message: 'Impossible de préparer le raccourci audio.' });
  }
}
async function retrieve() {
  const session = state.session;
  if (!session || state.phase === 'reading') return;
  if (Date.now() - session.startedAt >= APPLE_AUDIO_SESSION_TTL_MS) {
    cancel('Session expirée. Lancez une nouvelle dictée.');
    return;
  }
  patch({ phase: 'reading', message: 'Lecture du résultat après votre autorisation de collage…' });
  try {
    const raw = await navigator.clipboard.readText();
    if (state.session?.marker !== session.marker) return;
    if (Date.now() - session.startedAt >= APPLE_AUDIO_SESSION_TTL_MS) {
      cancel('Session expirée. Lancez une nouvelle dictée.');
      return;
    }
    const result = validateAppleAudioResult(raw, session.marker);
    if (!result.valid) { patch({ phase: 'error', message: result.error }); return; }
    persist();
    patch({ phase: 'done', session: undefined, result: result.result, elapsedMs: Date.now() - session.startedAt, message: 'Réponse récupérée. Aucune note réelle n’a été modifiée.' });
  } catch {
    if (state.session?.marker === session.marker) patch({ phase: 'error', message: 'Collage refusé ou indisponible. Réessayez « Récupérer le JSON audio » après la notification.' });
  }
}

export function AppleAudioNotesProbe({ onBeforeLaunch }: { onBeforeLaunch: () => void }) {
  const current = useSyncExternalStore(subscribe, snapshot);
  const fixtureId = useId();
  const active = current.session;
  const [elapsed, setElapsed] = useState(0);
  const [expanded, setExpanded] = useState(Boolean(current.session || current.result));
  useEffect(() => {
    if (!active) return;
    const tick = () => {
      const ms = Date.now() - active.startedAt;
      if (ms >= APPLE_AUDIO_SESSION_TTL_MS && state.session?.marker === active.marker) cancel('Session expirée. Lancez une nouvelle dictée.');
      else setElapsed(ms);
    };
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [active]);
  const fixture = appleAudioFixtures[current.fixture];
  const benchmark = current.result ? compareGradeFixture(fixture.text, current.result) : undefined;
  const returnUrl = typeof window === 'undefined' ? '' : window.location.origin + window.location.pathname + '#/evaluation/custom/configuration/protocols';
  return <details open={expanded} onToggle={event=>setExpanded(event.currentTarget.open)}>
    <summary>POC : dictée audio Apple sans clavier</summary>
    <p>Enregistrez avec le raccourci natif, sans Whisper ni collage entrant. Cloud implique un traitement en ligne ; utilisez uniquement des notes fictives anonymes. Le barème est fixe pour ce test, aucune note n’est enregistrée.</p>
    <details>
      <summary>Configurer une fois le raccourci audio</summary>
      <ol>
        <li>Dupliquez votre raccourci audio déjà testé et nommez la copie exactement <strong>{APPLE_AUDIO_SHORTCUT_NAME}</strong>.</li>
        <li>Au début, vérifiez que la variable « Entrée du raccourci » commence par <code>{APPLE_AUDIO_PREFIX}</code>. Sinon, arrêtez le raccourci.</li>
        <li>Gardez « Enregistrer l’audio », puis « Transcrire l’audio » (entrée : enregistrement).</li>
        <li>« Utiliser un modèle » Cloud (ou Sur l’appareil pour un essai distinct), suivi interactif désactivé. Copiez le prompt fictif ci-dessous et remplacez [Texte transcrit] par la variable de transcription.</li>
      </ol>
      <pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{APPLE_AUDIO_PROMPT_TEMPLATE}</pre>
      <ol start={5}>
        <li>Ajoutez une action « Texte » sur deux lignes : première ligne, variable « Entrée du raccourci » ; deuxième ligne, variable « Réponse » du modèle. La première ligne identifie la dictée actuelle (ne demandez pas au modèle de la recopier).</li>
        <li>« Copier dans le presse-papiers » utilise le résultat de cette action Texte. Puis « Afficher la notification » : Compagnon : les notes sont prêtes ✓. Retirez « Afficher le contenu ».</li>
        <li>Revenez dans Compagnon. Optionnel : « Ouvrir les URL » avec l’adresse fixe <code style={{overflowWrap:'anywhere'}}>{returnUrl}</code>. iOS peut ouvrir Safari plutôt que la PWA installée.</li>
      </ol>
    </details>
    <p><strong>Barème fictif :</strong> Q1 /4 · Q2 /3 · Q3 /3.</p>
    <Field label="Cas de dictée audio" htmlFor={fixtureId}><DesignSystemSelect id={fixtureId} disabled={!!active} value={current.fixture} onChange={event=>patch({ phase:'idle', fixture:Number(event.target.value), result:undefined, elapsedMs:undefined, message:'Prêt pour une nouvelle dictée.' })}>
      {appleAudioFixtures.map((item,index)=><option key={item.label} value={index}>{item.label}</option>)}
    </DesignSystemSelect></Field>
    {fixture.text ? <p><strong>À dire :</strong> {fixture.text}</p> : <p>Dictez librement des notes fictives sur Q1, Q2 et Q3.</p>}
    <Button disabled={!!active} onClick={()=>{setElapsed(0);launch(onBeforeLaunch);}}>Dicter avec Apple</Button>{' '}
    <Button variant="secondary" disabled={!active || current.phase==='reading'} onClick={()=>void retrieve()}>Récupérer le JSON audio</Button>{' '}
    {active&&<Button variant="secondary" onClick={()=>cancel()}>Annuler le test audio</Button>}
    {active&&<><p>Temps écoulé depuis le lancement : {Math.floor(elapsed/1000)} s (parcours complet, pas temps d’inférence).</p>
      <a href={buildAppleAudioShortcutUrl(active.marker)}>Ouvrir le raccourci audio si nécessaire</a></>}
    <StatusNotice tone={current.phase==='error'?'error':current.phase==='done'?'success':'info'}>{current.message}</StatusNotice>
    {current.result&&<div>
      {current.result.status==='clarification'?<p>Clarification : {current.result.message}</p>:<p>Notes proposées : {current.result.notes.map(pair=>pair.question+' : '+pair.points.toLocaleString('fr-FR')).join(' · ')}</p>}
      {benchmark!==undefined&&<StatusNotice tone={benchmark?'success':'error'}>{benchmark?'Cas audio réussi : toutes les valeurs attendues correspondent.':'Cas audio échoué : les valeurs ne correspondent pas.'}</StatusNotice>}
      {benchmark===undefined&&<p>Comparez les notes proposées avec vos paroles.</p>}
      <p>Durée totale jusqu’à la récupération : {Math.round((current.elapsedMs??0)/1000)} s.</p>
    </div>}
  </details>;
}
