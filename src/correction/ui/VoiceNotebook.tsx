import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from 'react';
import { Button, Dialog, Field, StatusNotice, TextInput } from '../../shared/ui/design-system/index.ts';
import {
  addNotebookCopy,
  applyNotebookCommands,
  createNotebook,
  notebookTotal,
  matchesNotebookSource,
  reweightNotebook,
  NotebookScoreAboveMaximumError,
  removeNotebookCopy,
  selectNotebookCopy,
  type Notebook,
  type NotebookQuestion,
  type NotebookOverflow,
} from '../domain/voiceNotebook.ts';
import { NotebookDictationError } from '../domain/voiceNotebookFeedback.ts';
import { resolveNotebookDictation, type DictatedPoint } from '../domain/voiceNotebookAutoApply.ts';
import { readNotebookResults, withNotebookProgress } from '../domain/voiceNotebookResults.ts';
import { VoiceNotebookOverview } from './VoiceNotebookOverview.tsx';
import { VoiceNotebookResults } from './VoiceNotebookResults.tsx';
import type { VoiceDictationSettings, VoiceNotebookPort } from '../ports/voiceNotebook.ts';
import { VoiceWaveform } from './VoiceWaveform.tsx';
import { beginVoiceRecording } from './voiceRecording.ts';
import './voiceNotebook.css';

type Assignment = { id: string; title: string; questions: NotebookQuestion[] };
type Props = {
  assignment: Assignment;
  visible: boolean;
  voice: VoiceNotebookPort;
  initialResults?: boolean;
  onReturn: () => void;
  settings: VoiceDictationSettings;
  onOpenSettings: () => void;
};

type Stage = 'permission' | 'recording' | 'preparing' | 'transcribing' | 'interpreting';
type Message = { tone: 'success' | 'error' | 'info' | 'warning'; text: string; manual?: boolean };
type Pending = { controller: AbortController; recording?: Awaited<ReturnType<typeof beginVoiceRecording>> };

const number = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 4 });
const stageLabel: Record<Stage, string> = {
  permission: 'En attente de l’autorisation du micro',
  recording: 'Micro ouvert',
  preparing: 'Préparation de l’extrait',
  transcribing: 'Transcription par Whisper',
  interpreting: 'Lecture des notes dictées',
};

function fault(error: unknown) {
  if (error instanceof DOMException && error.name === 'NotAllowedError') {
    return 'Accès au micro refusé. Autorisez-le dans le navigateur.';
  }
  if (error instanceof DOMException && error.name === 'NotFoundError') {
    return 'Aucun micro détecté. Branchez-en un.';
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

export function VoiceNotebook({ visible, ...props }: Props) {
  return visible ? <OpenNotebook key={props.assignment.id} {...props} /> : null;
}

function OpenNotebook({ initialResults, assignment, voice, onReturn, settings, onOpenSettings }: Omit<Props, 'visible'>) {
  const [{ notebook: initial, saved, error: loadError }] = useState(() => read(voice, assignment));
  const [book, setBook] = useState(initial);
  const [excelRequest, setExcelRequest] = useState(false);
  const [showResults, setShowResults] = useState(Boolean(initialResults && initial));
  const [resultsOpened, setResultsOpened] = useState(Boolean(initialResults && initial));
  const [persistedRevision, setPersistedRevision] = useState(() => saved ? initial?.revision ?? null : null);
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const [copyToRemove, setCopyToRemove] = useState<string | null>(null);
  const [addedCopy, setAddedCopy] = useState('');
  const copyNameInput = useRef<HTMLInputElement>(null);
  const { relay, relayToken, connection } = settings;
  const { endpoint, model } = connection;
  const [writtenPoints, setWrittenPoints] = useState<DictatedPoint[]>([]);
  const [rejectedPoints, setRejectedPoints] = useState<NotebookOverflow[]>([]);
  const [checkedCopies, setCheckedCopies] = useState<ReadonlySet<string>>(() => new Set());
  const [undo, setUndo] = useState<Notebook | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const pendingRef = useRef<Pending | null>(null);
  const previousStep = useRef<ReturnType<typeof setTimeout> | null>(null);
  const active = book?.copies.find(({ id }) => id === book.activeCopyId);
  const validRubric = !!book && matchesNotebookSource(book, assignment.questions) && book.questions.length > 0;
  const locked = !validRubric || stage !== null;
  const hasModel = !!endpoint.trim() && !!model.trim();
  const micConfigured = hasModel && !!relay.trim() && !!relayToken.trim();
  const results = book ? readNotebookResults(book) : null;
  const removing = book?.copies.find(({ id }) => id === copyToRemove);
  const removingNotes = removing ? Object.keys(removing.points).length : 0;

  useEffect(() => () => {
    pendingRef.current?.controller.abort();
    pendingRef.current = null;
    if (previousStep.current) clearTimeout(previousStep.current);
  }, []);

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

  function update(mutation: (current: Notebook) => Notebook, success?: string, keepUndo = false) {
    if (!book || locked || pendingRef.current) return false;
    try {
      const next = mutation(book);
      if (next !== book) {
        store(next, success, true);
        if (!success) setMessage(null);
        if (!keepUndo) {
          setUndo(null);
        }
      }
      return true;
    } catch (error) {
      setMessage({ tone: 'error', text: fault(error), manual: true });
      return false;
    }
  }

  function addCopy(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    if (update(current => addNotebookCopy(current, crypto.randomUUID(), name))) {
      setAddedCopy(`Copie de ${name.trim()} ajoutée.`);
      setSearch('');
      setName('');
      copyNameInput.current?.focus();
    }
  }

  function removeCopy() {
    if (!removing) return;
    setCopyToRemove(null);
    if (!update(current => removeNotebookCopy(current, removing.id), 'Copie supprimée du carnet.')) return;
    setWrittenPoints(points => points.filter(point => point.copyId !== removing.id));
    setCheckedCopies(previous => new Set([...previous].filter(id => id !== removing.id)));
    setAddedCopy('');
    requestAnimationFrame(() => copyNameInput.current?.focus());
  }

  function enterScore(copyId: string, questionId: string, rawValue: string) {
    const clean = rawValue.trim().replace(',', '.');
    if (clean && !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(clean)) {
      setMessage({ tone: 'error', text: 'Saisissez un nombre de points, ou laissez vide pour effacer.', manual: true });
      return false;
    }
    const savedScore = update((current) => applyNotebookCommands(current, {
      commands: [clean ? { type: 'score', copyId, questionId, points: Number(clean) } : { type: 'clear', copyId, questionId }],
      needsClarification: false,
    }), clean ? 'Points enregistrés dans le carnet.' : 'Note effacée du carnet.');
    if (savedScore) {
      setWrittenPoints(points => points.filter(point => point.copyId !== copyId || point.questionId !== questionId));
      setRejectedPoints(points => points.filter(point => point.copyId !== copyId || point.questionId !== questionId));
    }
    return savedScore;
  }

  function begin() {
    if (pendingRef.current || locked || !validRubric || !book?.copies.length) return null;
    const pending: Pending = {
      controller: new AbortController(),
    };
    pendingRef.current = pending;
    setMessage(null);
    setWrittenPoints([]);
    setRejectedPoints([]);
    changeStage('permission');
    return pending;
  }

  function isCurrent(pending: Pending) {
    return pendingRef.current === pending && !pending.controller.signal.aborted;
  }

  function markChecked(ids: string[]) {
    if (ids.length) setCheckedCopies(previous => new Set([...previous, ...ids]));
  }

  function end(pending: Pending, outcome?: Message, markActiveCopy = false) {
    if (!isCurrent(pending)) return;
    pendingRef.current = null;
    if (markActiveCopy && book?.activeCopyId) markChecked([book.activeCopyId]);
    pending.controller.abort();
    if (previousStep.current) clearTimeout(previousStep.current);
    changeStage(null);
    if (outcome) setMessage(outcome);
  }

  function cancel() {
    if (pendingRef.current) end(pendingRef.current, { tone: 'info', text: 'Dictée interrompue. Aucune note modifiée.' });
  }

  function startNetworkTimer(pending: Pending) {
    previousStep.current = setTimeout(() => {
      end(pending, { tone: 'error', text: 'Le serveur n’a pas répondu à temps. Vérifiez la connexion puis réessayez.' }, true);
    }, 75_000);
  }

  async function interpret(pending: Pending, source: string) {
    if (!isCurrent(pending) || !book) return;
    if (!source.trim()) throw new Error('Aucun texte reconnu. Réessayez.');
    changeStage('interpreting');
    const proposed = await voice.interpret(book, source, connection, pending.controller.signal);
    if (!isCurrent(pending)) return;
    let turn: ReturnType<typeof resolveNotebookDictation>;
    try {
      turn = resolveNotebookDictation(book, proposed);
    } catch (error) {
      const text = error instanceof NotebookDictationError ? error.message : 'Aucun point modifié. La vérification des notes a échoué. Réessayez.';
      end(pending, { tone: 'error', text }, true);
      return;
    }
    const { next, written, affected, rejected } = turn;
    const rejectedText = rejected.slice(0, 3).map(point =>
      affected.length > 1 ? `${point.copyLabel} : ${point.description}` : point.description).join(' ')
      + (rejected.length > 3 ? ` Autres notes non appliquées : ${rejected.length - 3}.` : '');
    if (rejected.length) {
      setRejectedPoints(rejected);
      if (!written.length) {
        end(pending, { tone: 'error', text: `${rejectedText} Aucune note modifiée.` });
        return;
      }
    } else markChecked(affected);
    if (!written.length && next.activeCopyId === book.activeCopyId) {
      end(pending, { tone: 'info', text: 'Notes inchangées : les mêmes points sont déjà enregistrés.' });
      return;
    }
    try {
      store(next);
      setUndo(book);
      setWrittenPoints(written);
      const saved = written.length === 1 ? '1 note enregistrée.' : `${written.length} notes enregistrées.`;
      if (rejected.length) {
        end(pending, { tone: 'warning', text: `${saved} ${rejectedText}` });
      } else {
        end(pending, { tone: 'success', text: written.length ? saved : 'Copie ouverte, aucune nouvelle note enregistrée.' });
      }
    } catch {
      end(pending, { tone: 'error', text: 'Les notes n’ont pas pu être enregistrées.' }, true);
    }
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
      const text = await voice.transcribe(audio, relay, relayToken, pending.controller.signal);
      if (!isCurrent(pending)) return;
      await interpret(pending, text);
    } catch (error) {
      if (isCurrent(pending) && active && error instanceof NotebookScoreAboveMaximumError) {
        setRejectedPoints([{ copyId: active.id, copyLabel: active.label, questionId: error.question.id,
          maxPoints: error.question.maxPoints, description: error.description }]);
        end(pending, { tone: 'error', text: error.message });
      } else end(pending, { tone: 'error', text: fault(error) }, true);
    }
  }

  async function record() {
    const pending = begin();
    if (!pending) return;
    try {
      const recording = await beginVoiceRecording(
        pending.controller.signal,
        () => { void finishRecording(pending); },
        () => end(pending, { tone: 'error', text: 'Le micro a interrompu l’enregistrement. Réessayez.' }, true),
      );
      if (!isCurrent(pending)) return;
      Object.assign(pending, { recording });
      changeStage('recording');
    } catch (error) {
      end(pending, { tone: 'error', text: fault(error) }, true);
    }
  }

  const held = useRef<Pending | null>(null);
  const onShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (showResults || removing || event.defaultPrevented) return;
    if (event.key === 'Escape' && pendingRef.current) {
      cancel();
      return;
    }
    if (event.code !== 'Space' || event.altKey || event.ctrlKey || event.metaKey ||
        event.target !== document.body || !micConfigured || !active) return;
    event.preventDefault();
    if (event.repeat || pendingRef.current || locked) return;
    void record();
    held.current = pendingRef.current;
  });
  const release = useEffectEvent((event: KeyboardEvent | FocusEvent) => {
    if ('code' in event && event.code !== 'Space') return;
    const pending = held.current;
    held.current = null;
    if (!pending || !isCurrent(pending)) return;
    if (event.type === 'blur' || !pending.recording) cancel();
    else void finishRecording(pending);
  });
  useEffect(() => {
    const down = (event: KeyboardEvent) => onShortcut(event);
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

  function undoDictation() {
    if (!book || !undo || locked) return;
    try {
      store({ ...undo, revision: book.revision + 1 }, 'Dernière dictée annulée.');
      setUndo(null);
      setWrittenPoints([]);
      setRejectedPoints([]);
    } catch (error) {
      setMessage({ tone: 'error', text: fault(error) });
    }
  }

  return <>
  {book && resultsOpened && <div className={showResults ? 'voice-notebook' : undefined} hidden={!showResults}>
    <div className="ds-action-group"><Button variant="secondary" onClick={() => setShowResults(false)}>← Retour au carnet</Button></div>
    <VoiceNotebookResults excelRequest={excelRequest} onSelectCopy={locked ? undefined : id => {
      update(current => selectNotebookCopy(current, id), undefined, true);
      setSearch('');
      setShowResults(false);
    }} visible={showResults} notebook={book} title={assignment.title} workbook={voice.workbook} connection={hasModel ? connection : undefined} onReweight={!locked ? maximums => {
      if (pendingRef.current) throw new Error('Terminez la dictée avant de modifier le barème.');
      const next = reweightNotebook(book, maximums);
      if (next === book) return;
      store(next);
      setUndo(null);
      setMessage(null);
      setWrittenPoints([]);
      setCheckedCopies(new Set());
    } : undefined} />
  </div>}

  {!showResults && <section className="voice-notebook" aria-labelledby="voice-notebook-title">
    <div className="voice-notebook-navigation">
      <nav className="voice-notebook-breadcrumb" aria-label="Fil d’Ariane">
        <ol>
          <li><Button variant="quiet" onClick={onReturn}>Mes devoirs</Button></li>
          <li aria-current="page">
            <span aria-hidden="true">›</span>
            <h2 id="voice-notebook-title">{assignment.title.trim() || 'Devoir sans titre'}</h2>
          </li>
        </ol>
      </nav>
      {book && voice.workbook && <Button variant="outline" disabled={stage !== null}
        onClick={() => { setResultsOpened(true); setShowResults(true); setExcelRequest(true); }}>Exporter vers Excel</Button>}
      {book && <Button variant="quiet" disabled={stage !== null}
        onClick={() => { setExcelRequest(false); setResultsOpened(true); setShowResults(true); }}>Résultats détaillés <span aria-hidden="true">→</span></Button>}
    </div>
    {removing && <Dialog title="Supprimer cette copie ?" subtitle={removing.label}
      onClose={() => setCopyToRemove(null)}
      actions={<>
        <Button variant="secondary" autoFocus onClick={() => setCopyToRemove(null)}>Annuler</Button>
        <Button variant="danger" disabled={locked} onClick={removeCopy}>Supprimer définitivement</Button>
      </>}>
      <p>{removingNotes > 0
        ? `La copie et ${removingNotes === 1 ? 'sa note saisie' : `ses ${removingNotes} notes saisies`} seront retirées du carnet. Les autres copies ne seront pas modifiées.`
        : 'Cette copie ne contient aucune note. Elle sera retirée du carnet.'}</p>
    </Dialog>}
    {loadError && <StatusNotice tone="error">{loadError}</StatusNotice>}
    {book && !validRubric && <StatusNotice tone="warning">Le barème ne correspond plus au carnet. Les notes sont conservées en lecture seule ; aucune réaffectation automatique ne sera effectuée.</StatusNotice>}
    {book && <>
      {message?.manual && <StatusNotice tone={message.tone}>{message.text}</StatusNotice>}
      <section className="voice-notebook-desk" aria-labelledby="voice-notebook-dictation">
        <header className="voice-notebook-desk-heading">
          <div className="voice-notebook-desk-title">
            <div className="voice-notebook-title-line" data-busy={stage !== null}>
              <h3 id="voice-notebook-dictation">Dictée des points</h3>
              {stage && <div className="voice-notebook-live" data-recording={stage === 'recording'} role="status">
                <span className={stage === 'recording' ? 'voice-notebook-live-announcement' : undefined}>{stageLabel[stage]}</span>
                {stage === 'recording' && pendingRef.current?.recording && <VoiceWaveform stream={pendingRef.current.recording.stream} />}
                <span className="voice-notebook-timer" aria-hidden="true">{elapsed} s</span>
              </div>}
              {message && !message.manual && (message.tone === 'success' || message.tone === 'info') &&
                <span className="voice-notebook-dictation-feedback" data-tone={message.tone} role="status">
                  {message.tone === 'success' && <span aria-hidden="true">✓</span>}{message.text}
                </span>}
            </div>
            <p>{active ? <>Copie active : <strong>{active.label}</strong>{micConfigured && !stage && ' · Maintenez Espace hors des champs pour dicter'}{stage === 'recording' && held.current && ' · Relâchez Espace pour terminer'}</> : 'Ajoutez une copie pour commencer.'}</p>
          </div>
          {stage ? <Button variant="quiet" className="voice-notebook-cancel" aria-label="Annuler" title="Annuler la dictée" onClick={cancel}>
            Annuler
          </Button> : null}
          <Button variant={stage === 'recording' ? 'primary' : 'outline'} className="voice-notebook-microphone"
            aria-label={stage === 'recording' ? 'Terminer la dictée' : 'Dicter'}
            title={stage === 'recording' ? 'Terminer la dictée' : 'Dicter'}
            disabled={stage !== 'recording' && (locked || !book.copies.length || !micConfigured)}
            onClick={() => {
              if (stage === 'recording' && pendingRef.current) void finishRecording(pendingRef.current);
              else void record();
            }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
              {stage === 'recording'
                ? <rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" stroke="none" />
                : <><rect x="9" y="2.5" width="6" height="12" rx="3" /><path d="M5 11v1a7 7 0 0 0 14 0v-1M12 19v3M9 22h6" /></>}
            </svg>
          </Button>
          {!stage && (!micConfigured || undo) && <div className="ds-action-group voice-notebook-desk-secondary">
            {!micConfigured && <Button variant="secondary" onClick={onOpenSettings}>Configurer la dictée dans Réglages IA</Button>}
            {undo && <Button variant="secondary" onClick={undoDictation} disabled={locked}>Annuler la dernière dictée</Button>}
          </div>}
        </header>

        {message && !message.manual && (message.tone === 'error' || message.tone === 'warning') &&
          <StatusNotice tone={message.tone}>{message.text}</StatusNotice>}
      </section>
      {results && <div className="voice-notebook-grid">
        <section className="voice-notebook-panel voice-notebook-roster" aria-labelledby="voice-notebook-copies">
          <h3 id="voice-notebook-copies">Copies du devoir</h3>
          <form className="voice-notebook-add-copy" onSubmit={addCopy}>
            <Field label="Nom de la copie" htmlFor="voice-copy-name">
              <TextInput ref={copyNameInput} id="voice-copy-name" value={name} onChange={(event) => {
                setName(event.target.value);
                setAddedCopy('');
              }} maxLength={100} disabled={locked} enterKeyHint="done" />
            </Field>
            <Button type="submit" variant="outline" aria-label="Ajouter une copie" disabled={locked || !name.trim()}>
              <span aria-hidden="true">+</span> Ajouter
            </Button>
          </form>
          <span className="visually-hidden" role="status">{addedCopy}</span>
          {results.rows.length ? <>
            <TextInput type="search" aria-label="Rechercher une copie" placeholder="Rechercher une copie" value={search}
              onChange={event => setSearch(event.target.value)} />
            <div className="voice-notebook-list-head" aria-hidden="true"><span>Élève</span><span>Note</span></div>
            <ul className="voice-notebook-copies">
              {results.rows.filter(row => row.label.toLocaleLowerCase('fr').includes(search.trim().toLocaleLowerCase('fr'))).map((row) => {
                const selected = row.id === book.activeCopyId;
                const nameId = `voice-copy-label-${row.id}`;
                const noteId = `voice-copy-note-${row.id}`;
                return <li key={row.id}>
                  <Button variant="row" onClick={() => update(current => selectNotebookCopy(current, row.id), undefined, true)}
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
              {active && <div className="voice-notebook-copy-actions">
                <strong>{number.format(notebookTotal(active))} / {number.format(results.max)}</strong>
                <Button variant="quiet" title="Supprimer la copie" aria-label="Supprimer la copie" disabled={locked}
                  onClick={() => setCopyToRemove(active.id)}>
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
                    strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5" />
                  </svg>
                </Button>
              </div>}
            </div>
            {active ? <>
              <p>{Object.keys(active.points).length < book.questions.length ? 'Total provisoire · Un champ vide indique une question non notée.' : 'Toutes les questions sont notées.'}</p>
              <div className="voice-notebook-input-grid">
                {book.questions.map((question, index) => {
                  const value = point(active.points, question.id)?.toString().replace('.', ',') ?? '';
                  const inputId = `voice-point-${index}`;
                  const refused = rejectedPoints.find(point =>
                    point.copyId === active.id && point.questionId === question.id && point.maxPoints === question.maxPoints);
                  const state = refused || value === '' && checkedCopies.has(active.id) ? 'missing'
                    : writtenPoints.some(point => point.copyId === active.id && point.questionId === question.id) ? 'written' : undefined;
                  const statusLabel = refused ? `Note dictée non appliquée. ${refused.description}` :
                    state === 'missing' ? 'À compléter' : state === 'written' ? 'Saisi par dictée' : undefined;
                  const statusId = statusLabel ? `${inputId}-dictation-status` : undefined;
                  return <div key={`${active.id}/${index}/${value}`} className="voice-notebook-score" data-voice-score={state}>
                    <Field label={`${index + 1}. ${question.label}`} htmlFor={inputId} hint={`Sur ${number.format(question.maxPoints)} points`}
                      labelAdornment={statusLabel && <span className="voice-notebook-score-mark" title={statusLabel} aria-hidden="true">
                        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" focusable="false">
                          {state === 'written' ? <path d="m3.3 8.3 3 3 6.4-6.6" /> : <path d="M8 3.2v6.2m0 3.15v.25" />}
                        </svg>
                      </span>}>
                      <TextInput id={inputId} inputMode="decimal" defaultValue={value} maxLength={14} disabled={locked} aria-describedby={statusId}
                        onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }}
                        onBlur={(event) => {
                          if (event.currentTarget.value === value) return;
                          if (!enterScore(active.id, question.id, event.currentTarget.value)) event.currentTarget.value = value;
                        }} />
                    </Field>
                    {statusLabel && <span hidden id={statusId}>{statusLabel}</span>}
                  </div>;
                })}
              </div>
            </> : <p>Ajoutez ou sélectionnez une copie.</p>}
          </section>
        </div>
      </div>}


    </>}
  </section>}
  </>;
}
