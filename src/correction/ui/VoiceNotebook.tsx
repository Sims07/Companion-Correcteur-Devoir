import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button, Field, StatusNotice, TextArea, TextInput } from '../../shared/ui/design-system/index.ts';
import {
  addNotebookCopy,
  applyNotebookCommands,
  createNotebook,
  notebookTotal,
  selectNotebookCopy,
  type Notebook,
  type NotebookQuestion,
} from '../domain/voiceNotebook.ts';
import { readNotebookResults, withNotebookProgress } from '../domain/voiceNotebookResults.ts';
import { VoiceNotebookOverview } from './VoiceNotebookOverview.tsx';
import { VoiceNotebookResults } from './VoiceNotebookResults.tsx';
import type { VoiceDictationSettings, VoiceNotebookPort } from '../ports/voiceNotebook.ts';
import { beginVoiceInterpretationTrace, type VoiceTraceOutcome, type VoiceTurnTrace } from '../../shared/ports/voiceInterpretationTrace.ts';
import { beginVoiceRecording, voiceRecordingLimit } from './voiceRecording.ts';
import './voiceNotebook.css';

type Assignment = { id: string; title: string; questions: NotebookQuestion[] };
type Props = {
  assignment: Assignment;
  visible: boolean;
  voice: VoiceNotebookPort;
  onReturn: () => void;
  settings: VoiceDictationSettings;
  onOpenSettings: () => void;
};

type Stage = 'permission' | 'recording' | 'preparing' | 'transcribing' | 'interpreting';
type Message = { tone: 'success' | 'error' | 'info'; text: string; manual?: boolean };
type Pending = { controller: AbortController; trace: VoiceTurnTrace | undefined; recording?: Awaited<ReturnType<typeof beginVoiceRecording>> };

const number = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 4 });
const stageLabel: Record<Stage, string> = {
  permission: 'En attente de l’autorisation du micro',
  recording: 'Micro ouvert',
  preparing: 'Préparation de l’extrait',
  transcribing: 'Transcription par Whisper',
  interpreting: 'Préparation des points proposés',
};

function fault(error: unknown) {
  if (error instanceof DOMException && error.name === 'NotAllowedError') {
    return 'Accès au micro refusé. Autorisez-le dans le navigateur ou saisissez le texte.';
  }
  if (error instanceof DOMException && error.name === 'NotFoundError') {
    return 'Aucun micro détecté. Branchez-en un ou saisissez le texte.';
  }
  return error instanceof Error ? error.message : 'L’opération n’a pas abouti. Réessayez.';
}

function read(voice: VoiceNotebookPort, assignment: Assignment) {
  try {
    const saved = voice.load(assignment.id);
    return { notebook: saved ?? createNotebook(assignment.id, assignment.questions), saved: saved !== null, error: '' };
  } catch (error) {
    return { notebook: null, saved: false, error: fault(error) };
  }
}

function point(points: Record<string, number> | undefined, id: string): number | undefined {
  return points && Object.hasOwn(points, id) ? points[id] : undefined;
}

function sameQuestions(current: NotebookQuestion[], saved: NotebookQuestion[]) {
  return current.length === saved.length && current.every((question, index) =>
    question.id === saved[index]?.id && question.maxPoints === saved[index]?.maxPoints && question.label === saved[index]?.label);
}

export function VoiceNotebook({ visible, ...props }: Props) {
  return visible ? <OpenNotebook key={props.assignment.id} {...props} /> : null;
}

function OpenNotebook({ assignment, voice, onReturn, settings, onOpenSettings }: Omit<Props, 'visible'>) {
  const [{ notebook: initial, saved, error: loadError }] = useState(() => read(voice, assignment));
  const [book, setBook] = useState(initial);
  const [showResults, setShowResults] = useState(false);
  const [persistedRevision, setPersistedRevision] = useState(() => saved ? initial?.revision ?? null : null);
  const [name, setName] = useState('');
  const [addingCopy, setAddingCopy] = useState(false);
  const addCopyTrigger = useRef<HTMLButtonElement>(null);
  const copyNameInput = useRef<HTMLInputElement>(null);
  const { relay, relayToken, connection } = settings;
  const { endpoint, model } = connection;
  const [transcript, setTranscript] = useState('');
  const [showTranscript, setShowTranscript] = useState(false);
  const [preview, setPreview] = useState<Notebook | null>(null);
  const [undo, setUndo] = useState<Notebook | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const pendingRef = useRef<Pending | null>(null);
  const previewTrace = useRef<VoiceTurnTrace | undefined>(undefined);
  const undoTrace = useRef<VoiceTurnTrace | undefined>(undefined);
  const previousStep = useRef<ReturnType<typeof setTimeout> | null>(null);
  const active = book?.copies.find(({ id }) => id === book.activeCopyId);
  const validRubric = !!book && sameQuestions(assignment.questions, book.questions) && book.questions.length > 0;
  const locked = !validRubric || stage !== null || preview !== null;
  const hasModel = !!endpoint.trim() && !!model.trim();
  const micConfigured = hasModel && !!relay.trim() && !!relayToken.trim();
  const results = book ? readNotebookResults(book) : null;

  useEffect(() => {
    if (addingCopy) copyNameInput.current?.focus();
  }, [addingCopy]);

  useEffect(() => () => {
    pendingRef.current?.trace?.outcome('abandoned');
    pendingRef.current?.controller.abort();
    previewTrace.current?.outcome('abandoned');
    pendingRef.current = null;
    if (previousStep.current) clearTimeout(previousStep.current);
  }, []);

  useEffect(() => {
    if (preview) previewHeading.current?.focus();
  }, [preview]);

  useEffect(() => {
    if (!stage) return;
    const since = Date.now();
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - since) / 1000)), 250);
    return () => clearInterval(timer);
  }, [stage]);

  function changeStage(next: Stage | null) {
    setElapsed(0);
    setStage(next);
  }

  function store(next: Notebook, success?: string, manual = false) {
    const recorded = withNotebookProgress(book, next);
    voice.save(recorded, persistedRevision);
    setPersistedRevision(recorded.revision);
    setBook(recorded);
    if (success) setMessage({ tone: 'success', text: success, manual });
  }

  function update(mutation: (current: Notebook) => Notebook, success?: string) {
    if (!book || locked || pendingRef.current) return false;
    try {
      const next = mutation(book);
      if (next !== book) {
        store(next, success, true);
        if (!success) setMessage(null);
        setUndo(null);
        undoTrace.current = undefined;
      }
      return true;
    } catch (error) {
      setMessage({ tone: 'error', text: fault(error), manual: true });
      return false;
    }
  }

  function addCopy(event: FormEvent) {
    event.preventDefault();
    if (update((current) => addNotebookCopy(current, crypto.randomUUID(), name))) closeCopyForm();
  }

  function closeCopyForm() {
    setName('');
    setAddingCopy(false);
    addCopyTrigger.current?.focus();
  }

  function enterScore(copyId: string, questionId: string, rawValue: string) {
    const clean = rawValue.trim().replace(',', '.');
    if (clean && !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(clean)) {
      setMessage({ tone: 'error', text: 'Saisissez un nombre de points, ou laissez vide pour effacer.', manual: true });
      return false;
    }
    return update((current) => applyNotebookCommands(current, {
      commands: [clean ? { type: 'score', copyId, questionId, points: Number(clean) } : { type: 'clear', copyId, questionId }],
      needsClarification: false,
    }), clean ? 'Points enregistrés dans le carnet.' : 'Note effacée du carnet.');
  }

  function begin(next: 'permission' | 'interpreting') {
    if (pendingRef.current || locked || !validRubric || !book?.copies.length) return null;
    const pending: Pending = {
      controller: new AbortController(),
      trace: beginVoiceInterpretationTrace(next === 'permission' ? 'microphone' : 'manual', [relayToken, connection.token]),
    };
    pendingRef.current = pending;
    setMessage(null);
    changeStage(next);
    return pending;
  }

  function isCurrent(pending: Pending) {
    return pendingRef.current === pending && !pending.controller.signal.aborted;
  }

  function end(pending: Pending, outcome?: Message, result?: VoiceTraceOutcome) {
    if (!isCurrent(pending)) return;
    pendingRef.current = null;
    if (result) pending.trace?.outcome(result, outcome?.tone === 'error' ? outcome.text : undefined);
    pending.controller.abort();
    if (previousStep.current) clearTimeout(previousStep.current);
    changeStage(null);
    if (outcome) setMessage(outcome);
  }

  function cancel() {
    if (pendingRef.current) end(pendingRef.current, { tone: 'info', text: 'Dictée interrompue. Aucune note modifiée.' }, 'cancelled');
  }

  function startNetworkTimer(pending: Pending) {
    previousStep.current = setTimeout(() => {
      end(pending, { tone: 'error', text: 'Le serveur n’a pas répondu à temps. Vérifiez la connexion puis réessayez.' }, 'failed');
    }, 75_000);
  }

  async function interpret(pending: Pending, source: string) {
    if (!isCurrent(pending) || !book) return;
    if (!source.trim()) throw new Error('Aucun texte reconnu. Réessayez ou saisissez le texte.');
    changeStage('interpreting');
    const proposed = await voice.interpret(book, source, connection, pending.controller.signal, pending.trace);
    if (!isCurrent(pending)) return;
    let next: Notebook;
    try {
      next = applyNotebookCommands(book, proposed);
    } catch (error) {
      end(pending, { tone: 'error', text: fault(error) }, 'validation-failed');
      return;
    }
    if (next.activeCopyId === book.activeCopyId && next.copies.every((copy, index) =>
      book.questions.every(({ id }) => point(copy.points, id) === point(book.copies[index]?.points, id)))) {
      end(pending, { tone: 'info', text: 'Aucun changement de notes proposé.' }, 'no-change');
      return;
    }
    previewTrace.current = pending.trace;
    setPreview(next);
    end(pending, { tone: 'info', text: 'Vérifiez les changements proposés avant de les appliquer.' }, 'proposal');
  }

  async function finishRecording(pending: Pending) {
    if (!isCurrent(pending) || !pending.recording) return;
    const recording = pending.recording;
    pending.recording = undefined;
    changeStage('preparing');
    startNetworkTimer(pending);
    try {
      const audio = await recording.finish();
      if (!isCurrent(pending)) return;
      changeStage('transcribing');
      const text = await voice.transcribe(audio, relay, relayToken, pending.controller.signal, pending.trace);
      if (!isCurrent(pending)) return;
      setTranscript(text);
      setShowTranscript(true);
      await interpret(pending, text);
    } catch (error) {
      end(pending, { tone: 'error', text: fault(error) }, 'failed');
    }
  }

  async function record() {
    const pending = begin('permission');
    if (!pending) return;
    try {
      const recording = await beginVoiceRecording(
        pending.controller.signal,
        () => { void finishRecording(pending); },
        () => end(pending, { tone: 'error', text: 'Le micro a interrompu l’enregistrement. Réessayez.' }, 'failed'),
      );
      if (!isCurrent(pending)) return;
      Object.assign(pending, { recording });
      changeStage('recording');
    } catch (error) {
      end(pending, { tone: 'error', text: fault(error) }, 'failed');
    }
  }

  async function interpretText() {
    const pending = begin('interpreting');
    if (!pending) return;
    startNetworkTimer(pending);
    try {
      await interpret(pending, transcript);
    } catch (error) {
      end(pending, { tone: 'error', text: fault(error) }, 'failed');
    }
  }

  function confirm() {
    if (!book || !preview || !validRubric) return;
    try {
      store(preview, 'Dictée appliquée et enregistrée dans le carnet.');
      setUndo(book);
      previewTrace.current?.outcome('applied');
      undoTrace.current = previewTrace.current;
      previewTrace.current = undefined;
      setPreview(null);
      setTranscript('');
      setShowTranscript(false);
    } catch (error) {
      previewTrace.current?.outcome('save-failed', fault(error));
      setMessage({ tone: 'error', text: fault(error) });
    }
  }

  function undoDictation() {
    if (!book || !undo || locked) return;
    try {
      store({ ...undo, revision: book.revision + 1 }, 'Dernière dictée annulée.');
      undoTrace.current?.outcome('undone');
      undoTrace.current = undefined;
      setUndo(null);
    } catch (error) {
      setMessage({ tone: 'error', text: fault(error) });
    }
  }

  if (book && showResults) return <div className="voice-notebook">
    <div className="ds-action-group"><Button variant="secondary" onClick={() => setShowResults(false)}>← Retour au carnet</Button></div>
    <VoiceNotebookResults notebook={book} title={assignment.title} />
  </div>;

  return <section className="voice-notebook" aria-labelledby="voice-notebook-title">
    <div className="voice-notebook-navigation">
      <Button variant="quiet" onClick={onReturn}>← Retour aux devoirs</Button>
      {book && <Button variant="quiet" disabled={stage !== null || preview !== null}
        onClick={() => setShowResults(true)}>Résultats détaillés <span aria-hidden="true">→</span></Button>}
    </div>
    <header className="voice-notebook-title">
      <p>Carnet de correction</p>
      <h2 id="voice-notebook-title">{assignment.title.trim() || 'Devoir sans titre'}</h2>
    </header>
    {loadError && <StatusNotice tone="error">{loadError}</StatusNotice>}
    {book && !validRubric && <StatusNotice tone="warning">Le barème ne correspond plus au carnet. Les notes sont conservées en lecture seule ; aucune réaffectation automatique ne sera effectuée.</StatusNotice>}
    {book && <>
      {message?.manual && <StatusNotice tone={message.tone}>{message.text}</StatusNotice>}
      <section className="voice-notebook-desk" aria-labelledby="voice-notebook-dictation">
        <header className="voice-notebook-desk-heading">
          <span className="voice-notebook-microphone" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
              <rect x="9" y="2.5" width="6" height="12" rx="3" />
              <path d="M5 11v1a7 7 0 0 0 14 0v-1M12 19v3M9 22h6" />
            </svg>
          </span>
          <div>
            <h3 id="voice-notebook-dictation">Dictée des points</h3>
            <p>{active ? <>Copie active : <strong>{active.label}</strong></> : 'Ajoutez une copie pour commencer.'}</p>
          </div>
          <span className="voice-notebook-steps">{preview ? '2 / 2 · Vérifier' : '1 / 2 · Dicter'}</span>
        </header>

        {preview ? <section className="voice-notebook-preview" aria-labelledby="voice-notebook-preview">
          <h4 id="voice-notebook-preview" tabIndex={-1} ref={previewHeading}>Vérifier la dictée</h4>
          <p>Les points ne seront enregistrés qu’après votre validation.</p>
          <ul className="voice-notebook-changes">{preview.copies.flatMap((copy) => book.questions.flatMap((question, index) => {
            const previousCopy = book.copies.find(({ id }) => id === copy.id);
            const before = point(previousCopy?.points, question.id);
            const after = point(copy.points, question.id);
            const describe = (score: number | undefined) => score === undefined ? 'non notée' : number.format(score);
            return before !== after ? [<li key={`${copy.id}/${question.id}`}>
              <span><strong>{copy.label}</strong><small>{index + 1}. {question.label}</small></span>
              <span className="voice-notebook-values"><span className="voice-notebook-before">Avant : {describe(before)}</span><strong>Après : {describe(after)}{after !== undefined ? ` / ${number.format(question.maxPoints)}` : ''}</strong></span>
            </li>] : [];
          }))}</ul>
          {preview.activeCopyId !== book.activeCopyId && <p>Copie ouverte après application : <strong>{preview.copies.find(({ id }) => id === preview.activeCopyId)?.label ?? 'aucune'}</strong></p>}
          <div className="ds-action-group">
            <Button onClick={confirm}>Appliquer la dictée</Button>
            <Button variant="secondary" onClick={() => {
              previewTrace.current?.outcome('rejected');
              previewTrace.current = undefined;
              setPreview(null);
              setMessage(null);
            }}>Ne pas appliquer</Button>
          </div>
        </section> : <>
          <div className="voice-notebook-capture" data-busy={stage !== null}>
            {stage ? <p className="voice-notebook-live" role="status">
              {stageLabel[stage]}<span aria-hidden="true">{stage === 'recording' ? ` · ${elapsed} / ${voiceRecordingLimit} s` : ` · ${elapsed} s`}</span>
            </p> : <p className="voice-notebook-example">« Deux points à la question 1, un point et demi à la question 2. »</p>}
            <div className="ds-action-group">
              {stage === 'recording' ? <Button onClick={() => { if (pendingRef.current) void finishRecording(pendingRef.current); }}>Terminer la dictée</Button>
                : !stage && <Button onClick={() => { void record(); }} disabled={locked || !book.copies.length || !micConfigured}>Dicter</Button>}
              {stage && <Button variant="secondary" onClick={cancel}>Arrêter</Button>}
              {!stage && !micConfigured && <Button variant="secondary" onClick={onOpenSettings}>Configurer la dictée dans Réglages IA</Button>}
            </div>
          </div>

          {message && !message.manual && <StatusNotice tone={message.tone}>{message.text}</StatusNotice>}
          <details className="voice-notebook-disclosure" open={showTranscript}
            onToggle={event => setShowTranscript(event.currentTarget.open)}>
            <summary>{transcript ? 'Relire ou corriger la transcription' : 'Saisir une consigne au clavier'}</summary>
            <Field label="Texte à interpréter" htmlFor="voice-transcript" hint="Vous pouvez modifier le texte avant de relancer l’interprétation.">
              <TextArea id="voice-transcript" value={transcript} rows={3} maxLength={2400} disabled={locked} onChange={(event) => setTranscript(event.target.value)} />
            </Field>
            <Button variant="secondary" onClick={() => { void interpretText(); }} disabled={locked || !book.copies.length || !hasModel || !transcript.trim()}>Interpréter le texte</Button>
          </details>
          {undo && <div className="ds-action-group"><Button variant="secondary" onClick={undoDictation} disabled={locked}>Annuler la dernière dictée</Button></div>}
        </>}
        {preview && message?.tone === 'error' && <StatusNotice tone="error">{message.text}</StatusNotice>}
      </section>
      {results && <div className="voice-notebook-grid">
        <section className="voice-notebook-panel voice-notebook-roster" aria-labelledby="voice-notebook-copies">
          <div className="voice-notebook-section-heading">
            <h3 id="voice-notebook-copies">Copies du devoir</h3>
            <Button ref={addCopyTrigger} variant="outline" disabled={locked}
              aria-expanded={addingCopy} onClick={() => addingCopy ? closeCopyForm() : setAddingCopy(true)}>
              <span aria-hidden="true">+</span> Ajouter une copie
            </Button>
          </div>
          {addingCopy && <form className="voice-notebook-row" onSubmit={addCopy} onKeyDown={event => {
            if (event.key === 'Escape' && !locked) closeCopyForm();
          }}>
            <Field label="Nom de la copie" htmlFor="voice-copy-name">
              <TextInput ref={copyNameInput} id="voice-copy-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={100} disabled={locked} />
            </Field>
            <Button type="submit" variant="secondary" disabled={locked || !name.trim()}>Ajouter la copie</Button>
          </form>}
          {results.rows.length ? <>
            <div className="voice-notebook-list-head" aria-hidden="true"><span>Élève</span><span>Note</span></div>
            <ul className="voice-notebook-copies">
              {results.rows.map((row) => {
                const selected = row.id === book.activeCopyId;
                const nameId = `voice-copy-label-${row.id}`;
                const noteId = `voice-copy-note-${row.id}`;
                return <li key={row.id}>
                  <Button variant="row" onClick={() => update(current => selectNotebookCopy(current, row.id))}
                    disabled={locked} aria-pressed={selected} aria-labelledby={nameId} aria-describedby={noteId}>
                    <span className="voice-notebook-copy-label">
                      <span id={nameId}>{row.label}</span>
                      {selected && <small aria-hidden="true">Copie active</small>}
                    </span>
                    <span id={noteId} className="voice-notebook-copy-note">
                      {row.total !== null ? `${number.format(row.total)} / ${number.format(results.max)}` : <>
                        {row.answered ? 'En cours' : 'À corriger'}
                        {!!row.answered && <small>{row.answered} / {book.questions.length} questions notées</small>}
                      </>}
                    </span>
                    <svg aria-hidden="true" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor">
                      <path d="m6 3 5 5-5 5" />
                    </svg>
                  </Button>
                </li>;
              })}
            </ul>
          </> : <p>Aucune copie pour l’instant.</p>}
        </section>

        <div className="voice-notebook-panel voice-notebook-grading">
          <VoiceNotebookOverview notebook={book} results={results} />
          <section className="voice-notebook-points" aria-labelledby="voice-notebook-points">
            <div className="voice-notebook-section-heading">
              <h3 id="voice-notebook-points">{active ? `Points · ${active.label}` : 'Points par question'}</h3>
              {active && <strong>{number.format(notebookTotal(active))} / {number.format(results.max)}</strong>}
            </div>
            {active ? <>
              <p>Un champ vide indique une question non notée.</p>
              <div className="voice-notebook-input-grid">
                {book.questions.map((question, index) => {
                  const value = point(active.points, question.id)?.toString().replace('.', ',') ?? '';
                  const inputId = `voice-point-${index}`;
                  return <Field key={`${active.id}/${index}/${value}`} label={`${index + 1}. ${question.label}`} htmlFor={inputId} hint={`Sur ${number.format(question.maxPoints)} points`}>
                    <TextInput id={inputId} inputMode="decimal" defaultValue={value} maxLength={14} disabled={locked}
                      onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }}
                      onBlur={(event) => {
                        if (event.currentTarget.value === value) return;
                        if (!enterScore(active.id, question.id, event.currentTarget.value)) event.currentTarget.value = value;
                      }} />
                  </Field>;
                })}
              </div>
            </> : <p>Ajoutez ou sélectionnez une copie.</p>}
          </section>
        </div>
      </div>}


    </>}
  </section>;
}
