import { enterIndividualBonus, individualBonusLabel, individualBonusPoints, totalWithIndividualBonus } from '../domain/individualBonus.ts';
import { notebookVoiceReference } from '../domain/notebookVoiceReference.ts';
import { notebookSections } from '../domain/notebookSections.ts';
import { isBonus } from '../domain/notebookBonus.ts';
import { NotebookExplanation, NotebookPdf, type ReviewServices } from './NotebookReview.tsx';
import { lostPoints, notebookReview } from '../domain/notebookReview.ts';
import { useVoiceWarmup } from './useVoiceWarmup.ts';
import { Fragment, useEffect, useEffectEvent, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { sumGradeScores } from '../../shared/domain/scorePrecision.ts';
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
  renameNotebookCopy,
  selectNotebookCopy,
  type Notebook,
  type NotebookQuestion,
  type NotebookOverflow,
} from '../domain/voiceNotebook.ts';
import { NotebookDictationError } from '../domain/voiceNotebookFeedback.ts';
import { resolveNotebookDictation, type DictatedPoint } from '../domain/voiceNotebookAutoApply.ts';
import { recordScaleJustification } from '../domain/scaleJustification.ts';
import { readNotebookResults, withNotebookProgress } from '../domain/voiceNotebookResults.ts';
import type { LocalCorrection } from '../domain/localCorrection.ts';
import { projectNotebookCorrections } from '../domain/notebookArchivedCorrections.ts';
import { alignNotebookQuestions, mergePendingNotebookExtension } from '../domain/notebookRoster.ts';
import { NotebookFrame, NotebookTabs } from './NotebookTabs.tsx';
import type { AssessmentType, locationOf } from '../domain/gradebook.ts';
import { CopyActionIcon } from './components/CopyActionIcon.tsx';
import { VoiceNotebookOverview } from './VoiceNotebookOverview.tsx';
import { VoiceNotebookResults } from './VoiceNotebookResults.tsx';
import type { VoiceDictationSettings, VoiceNotebookPort } from '../ports/voiceNotebook.ts';
import { VoiceWaveform } from './VoiceWaveform.tsx';
import { beginVoiceRecording } from './voiceRecording.ts';
import './voiceNotebook.css';

const longDate = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'UTC' });

type Assignment = { id: string; title: string; context?: ReturnType<typeof locationOf>; date?: string; questions: NotebookQuestion[] };
type Props = ReviewServices & {
  assignment: Assignment;
  visible: boolean;
  onCorrectCopies?: () => void;
  pendingJobs?: readonly import('../domain/notebookSummary.ts').NotebookJob[];
  returnCorrectionId?: string;
  validatedCorrections?: readonly LocalCorrection[];
  onOpenCorrection?: (id: string) => void;
  voice: VoiceNotebookPort;
  gradebook?: boolean;
  notebookActions?: ReactNode;
  onChangeCategory?: (value: AssessmentType | undefined) => boolean;
  onRenameAssignment?: (title: string) => boolean;
  onRubric?: () => void;
  initialResults?: boolean;
  initialAdjustment?: boolean;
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
    return { notebook: saved ? alignNotebookQuestions(saved, assignment.questions) : createNotebook(assignment.id, assignment.questions), savedRevision: saved?.revision ?? null, error: '' };
  } catch (error) {
    return { notebook: null, savedRevision: null, error: fault(error) };
  }
}

function point(points: Record<string, number> | undefined, id: string): number | undefined {
  return points && Object.hasOwn(points, id) ? points[id] : undefined;
}

export function VoiceNotebook({ visible, ...props }: Props) {
  return visible ? <OpenNotebook key={props.assignment.id} {...props} /> : null;
}

function OpenNotebook({ loadCorrection, exportPdf, onCorrectCopies, pendingJobs = [], returnCorrectionId, gradebook, notebookActions, onChangeCategory, onRenameAssignment, onRubric, initialResults, initialAdjustment, assignment, voice, validatedCorrections, onOpenCorrection, onReturn, settings, onOpenSettings }: Omit<Props, 'visible'>) {
  const [{ notebook: initial, savedRevision, error: loadError }] = useState(() => read(voice, assignment));
  const [savedBook, setBook] = useState(initial);
  const [assignmentRename, setAssignmentRename] = useState<{ value: string; error?: string } | null>(null);
  const projection = useMemo(() => savedBook ? projectNotebookCorrections(savedBook, assignment.questions, validatedCorrections ?? [])
    : null, [savedBook, assignment.questions, validatedCorrections]);
  const [restoring, setRestoring] = useState(Boolean(returnCorrectionId));
  const book = useMemo(() => {
    const current = projection?.notebook;
    if (!current || !restoring) return current ?? null;
    const target = current.copies.find(copy => copy.archivedCorrection?.id === returnCorrectionId);
    return target ? { ...current, activeCopyId: target.id } : current;
  }, [projection, restoring, returnCorrectionId]);
  const openCorrectionIds = useMemo(() => new Set(validatedCorrections?.map(item => item.id)), [validatedCorrections]);
  const [excelRequest, setExcelRequest] = useState(false);
  const [showResults, setShowResults] = useState(Boolean(initialResults && initial));
  const [resultsOpened, setResultsOpened] = useState(Boolean(initialResults && initial));
  const [persistedRevision, setPersistedRevision] = useState(savedRevision);
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const [copyToRemove, setCopyToRemove] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; label: string; error?: string } | null>(null);
  const renameInput = useRef<HTMLInputElement>(null);
  const renamingId = renaming?.id;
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
  const [display, setDisplay] = useState<'all' | 'lost' | 'hidden'>('all');
  const archive = active?.archivedCorrection && validatedCorrections?.find(item => item.id === active.archivedCorrection?.id);
  const correction = archive?.snapshot ? archive : undefined;
  const losses = active && book ? book.questions.filter(question => lostPoints(active, question)) : [];
  const [section, setSection] = useState<string>();
  const filtered = !!correction && display === 'lost';
  const sections = gradebook && book && active && !filtered && book.questions.length > 5
    && book.questions.some(q => q.parent) ? notebookSections(book.questions, active.points) : [];
  const selected = sections.length > 1 && section !== 'all'
    ? sections.find(item => item.id === section) ?? sections[0] : undefined;
  const previousCopy = book && active ? book.copies[book.copies.indexOf(active) - 1] : undefined;
  const nextCopy = book && active ? book.copies[book.copies.indexOf(active) + 1] : undefined;
  const validRubric = !!book && matchesNotebookSource(book, assignment.questions) && book.questions.length > 0;
  const locked = !validRubric || stage !== null;
  const hasModel = !!endpoint.trim() && !!model.trim();
  const micConfigured = hasModel && !!relay.trim() && !!relayToken.trim();
  const warmup = useVoiceWarmup(voice, micConfigured && validRubric && !showResults ? connection : undefined);
  const pendingCopies = pendingJobs.length;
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

  useEffect(() => {
    if (!renamingId) return;
    // The native dialog is opened by the Design System after mounting.
    const frame = requestAnimationFrame(() => { renameInput.current?.focus(); renameInput.current?.select(); });
    return () => cancelAnimationFrame(frame);
  }, [renamingId]);

  function changeStage(next: Stage | null) {
    setElapsed(0);
    setStage(next);
  }

  function store(next: Notebook, success?: string, manual = false) {
    const recorded = mergePendingNotebookExtension(book, withNotebookProgress(book, next), persistedRevision);
    voice.save(recorded, persistedRevision);
    setPersistedRevision(recorded.revision);
    setRestoring(false); setBook(recorded);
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
      if (micConfigured) studentHeading.current?.focus();
      else copyNameInput.current?.focus();
    }
  }

  function renameCopy(event: FormEvent) {
    event.preventDefault();
    if (!renaming || !book || locked || pendingRef.current) return;
    try {
      const next = renameNotebookCopy(book, renaming.id, renaming.label);
      if (next !== book) {
        store(next, 'Nom modifié. Les notes sont conservées.', true);
        // An earlier dictation snapshot includes the old label.
        setUndo(null);
      }
      setRenaming(null);
    } catch (error) {
      setRenaming({ ...renaming, error: fault(error) });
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
    if (rejected.length || written.length) setSection('all');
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
      const text = await voice.transcribe(audio, relay, relayToken, pending.controller.signal, book?.questions.length);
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
      warmup.start();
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

  const questionStart = useRef<HTMLDivElement>(null);
  function navigateQuestion(id: string) {
    setSection(id);
    requestAnimationFrame(() => questionStart.current?.scrollIntoView?.({ block: 'start' }));
  }
  const studentHeading = useRef<HTMLHeadingElement>(null);
  const focusedCorrection = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!returnCorrectionId || focusedCorrection.current === returnCorrectionId || showResults
      || active?.archivedCorrection?.id !== returnCorrectionId || !book) return;
    const missing = book.questions.findIndex(question => !Object.hasOwn(active.points, question.id));
    const target = missing < 0 ? studentHeading.current : document.getElementById('voice-point-' + missing);
    target?.focus();
    focusedCorrection.current = returnCorrectionId;
  }, [active, book, returnCorrectionId, showResults]);
  const held = useRef<Pending | null>(null);
  const onShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (showResults || removing || event.defaultPrevented) return;
    if (event.key === 'Escape' && pendingRef.current) {
      cancel();
      return;
    }
    if (event.code !== 'Space' || event.altKey || event.ctrlKey || event.metaKey ||
        (event.target !== document.body && event.target !== studentHeading.current) || !micConfigured || !active) return;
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

  const { context, date } = assignment;
  const assessmentDate = gradebook && date && Number.isFinite(Date.parse(date)) &&
    <time dateTime={date}>{longDate.format(new Date(date))}</time>;
  const pages = <>
  {book && resultsOpened && <div data-gradebook={gradebook} className={showResults ? 'voice-notebook' : undefined} hidden={!showResults}>
    <VoiceNotebookResults pendingJobs={pendingJobs} onCopies={onCorrectCopies} initialAdjustment={initialAdjustment} gradebook={gradebook} date={assessmentDate} onRubric={onRubric} onReturn={() => setShowResults(false)} excelRequest={excelRequest} onSelectCopy={locked ? undefined : id => {
      update(current => selectNotebookCopy(current, id), undefined, true);
      setSearch('');
      setShowResults(false);
    }} onOpenCorrection={!locked ? onOpenCorrection : undefined} openCorrectionIds={openCorrectionIds} visible={showResults} notebook={book} title={assignment.title} scalePdf={voice.scalePdf} workbook={voice.workbook} connection={hasModel ? connection : undefined} onReweight={!locked ? (maximums, preview) => {
      if (pendingRef.current) throw new Error('Terminez la dictée avant de modifier le barème.');
      const next = preview ?? reweightNotebook(book, maximums);
      if (next === book) return;
      store(recordScaleJustification(book, next, new Date().toISOString()));
      setUndo(null);
      setMessage(null);
      setWrittenPoints([]);
      setCheckedCopies(new Set());
    } : undefined} />
  </div>}

  {!showResults && <section className="voice-notebook" data-gradebook={gradebook} aria-labelledby="voice-notebook-title">
    {gradebook && <NotebookTabs active="entry" onCopies={onCorrectCopies} busy={stage !== null} onRubric={onRubric}
      onEntry={() => (active ? studentHeading.current : copyNameInput.current)?.focus()}
      onStats={book ? () => { setExcelRequest(false); setResultsOpened(true); setShowResults(true); } : undefined} />}
    <div className="voice-notebook-navigation">
      {gradebook ? <div className="gb-title">
        <div className="gb-title-editor">
          <h2 id="voice-notebook-title">{assignment.title.trim() || 'Devoir sans titre'}</h2>
          {onRenameAssignment && <Button variant="quiet" title="Renommer le devoir" aria-label="Renommer le devoir"
            disabled={stage !== null} onClick={() => setAssignmentRename({ value: assignment.title })}>
            <CopyActionIcon name="edit" />
          </Button>}
        </div>
        {assessmentDate}</div> : <nav className="voice-notebook-breadcrumb" aria-label="Fil d’Ariane">
        <ol>
          <li><Button variant="quiet" onClick={onReturn}>Mes devoirs</Button></li>
          <li aria-current="page">
            <span aria-hidden="true">›</span>
            <h2 id="voice-notebook-title">{assignment.title.trim() || 'Devoir sans titre'}</h2>
          </li>
        </ol>
      </nav>}
      {gradebook && book && results && <VoiceNotebookOverview compact pendingJobs={pendingJobs} notebook={book} results={results} />}
      <div className="ds-action-group">
      {book && onCorrectCopies && <Button variant="secondary" disabled={locked} onClick={onCorrectCopies}>
        {pendingCopies ? `Suivi des copies (${pendingCopies})` : 'Corriger avec l’IA'}
      </Button>}
      {book && voice.workbook && <Button variant="outline" disabled={stage !== null}
        onClick={() => { setResultsOpened(true); setShowResults(true); setExcelRequest(true); }}>Exporter vers Excel</Button>}
      {!gradebook && book && <Button variant="quiet" disabled={stage !== null}
        onClick={() => { setExcelRequest(false); setResultsOpened(true); setShowResults(true); }}>Résultats détaillés <span aria-hidden="true">→</span></Button>}
      </div>
    </div>
    {assignmentRename && onRenameAssignment && <Dialog title="Renommer le devoir" onClose={() => setAssignmentRename(null)}
      actions={<>
        <Button variant="secondary" onClick={() => setAssignmentRename(null)}>Annuler</Button>
        <Button type="submit" form="voice-rename-assignment"
          disabled={!assignmentRename.value.trim() || assignmentRename.value.trim() === assignment.title.trim()}>Enregistrer</Button>
      </>}>
      <form id="voice-rename-assignment" onSubmit={event => {
        event.preventDefault();
        const title = assignmentRename.value.trim();
        if (!title || title === assignment.title.trim()) return;
        if (onRenameAssignment(title)) setAssignmentRename(null);
        else setAssignmentRename({ value: assignmentRename.value, error: 'Le titre n’a pas été enregistré. Vérifiez le stockage local puis réessayez.' });
      }}>
        <Field label="Intitulé du devoir" htmlFor="voice-assignment-title" error={assignmentRename.error} required>
          <TextInput id="voice-assignment-title" autoFocus value={assignmentRename.value}
            onChange={event => setAssignmentRename({ value: event.target.value })} />
        </Field>
      </form>
    </Dialog>}
    {renaming && <Dialog title="Modifier le nom de l’étudiant" onClose={() => setRenaming(null)}
      actions={<>
        <Button variant="secondary" onClick={() => setRenaming(null)}>Annuler</Button>
        <Button type="submit" form="voice-rename-copy" disabled={locked || !renaming.label.trim()}>Enregistrer</Button>
      </>}>
      <form id="voice-rename-copy" onSubmit={renameCopy}>
        <Field label="Nom de l’étudiant" htmlFor="voice-rename-label" error={renaming.error} required>
          <TextInput ref={renameInput} id="voice-rename-label" maxLength={120} value={renaming.label}
            onChange={event => setRenaming({ ...renaming, label: event.target.value, error: undefined })} />
        </Field>
      </form>
    </Dialog>}
    {removing && <Dialog title="Supprimer cette copie ?" subtitle={removing.label}
      onClose={() => setCopyToRemove(null)}
      actions={<>
        <Button variant="secondary" autoFocus onClick={() => setCopyToRemove(null)}>Annuler</Button>
        <Button variant="danger" disabled={locked} onClick={removeCopy}>Supprimer définitivement</Button>
      </>}>
      <p>{removing.archivedCorrection ? 'Cette ligne sera retirée du carnet. La correction archivée et son PDF restent disponibles dans le suivi des copies.' : removingNotes > 0
        ? `La copie et ${removingNotes === 1 ? 'sa note saisie' : `ses ${removingNotes} notes saisies`} seront retirées du carnet. Les autres copies ne seront pas modifiées.`
        : 'Cette copie ne contient aucune note. Elle sera retirée du carnet.'}</p>
    </Dialog>}
    {!!projection?.notImported && <StatusNotice tone="warning">{projection.notImported} copie(s) validée(s) n’ont pas pu rejoindre le carnet : vérifiez le barème ou la limite de 100 copies. Elles restent dans le suivi des copies.</StatusNotice>}
    {loadError && <StatusNotice tone="error">{loadError}</StatusNotice>}
    {book && !validRubric && <StatusNotice tone="warning">Le barème ne correspond plus au carnet. Les notes sont conservées en lecture seule ; aucune réaffectation automatique ne sera effectuée.</StatusNotice>}
    {book && <>
      {message?.manual && <StatusNotice tone={message.tone}>{message.text}</StatusNotice>}
      {!gradebook && results && <VoiceNotebookOverview notebook={book} results={results} />}
      {results && <div className="voice-notebook-grid">
        <section className="voice-notebook-panel voice-notebook-roster" aria-labelledby="voice-notebook-copies">
          {sections.length > 1 && <nav className="gb-questions" aria-label="Questions du barème">
            <h3>Questions</h3>
            {sections.map(item => <Button key={item.id} variant={selected === item ? 'outline' : 'quiet'}
              aria-pressed={selected === item} onClick={() => navigateQuestion(item.id)}>
              <span>Q{item.number} · {item.label}</span>
              <small>{item.total === null ? '—' : number.format(item.total)} / {number.format(item.maximum)}
                {item.missing ? ' · ' + item.missing + ' à saisir' : ' · ✓'}</small>
            </Button>)}
            <Button variant="quiet" aria-pressed={!selected} onClick={() => navigateQuestion('all')}>Toutes les questions</Button>
          </nav>}
          <h3 id="voice-notebook-copies" aria-label="Copies du devoir">Copies</h3>
          <form className="voice-notebook-add-copy" onSubmit={addCopy}>
            <Field label="Nom de la copie" htmlFor="voice-copy-name">
              <TextInput ref={copyNameInput} id="voice-copy-name" autoFocus={!locked && book.copies.length === 0}
                value={name} onChange={(event) => {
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
                return <li key={row.id}>
                  <Button variant="row" onClick={() => {
                    if (update(current => selectNotebookCopy(current, row.id), undefined, true)) studentHeading.current?.focus();
                  }}
                    disabled={locked} aria-pressed={selected}>
                    <span className="voice-notebook-copy-label">
                      <span>{row.label}</span>
                      {selected && <small>Copie active</small>}
                    </span>
                    <span className="voice-notebook-copy-note">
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
          </> : <p>{pendingCopies ? 'Les copies importées sont disponibles dans le suivi des copies.' : 'Aucune copie pour l’instant.'}</p>}
        </section>

        <div className="voice-notebook-panel voice-notebook-grading">
          <section className="voice-notebook-points" aria-labelledby="voice-notebook-points">
            <div className="voice-notebook-section-heading">
              <div className="voice-student">
                <h3 ref={studentHeading} tabIndex={-1} id="voice-notebook-points"
                  aria-label={active ? `Points · ${active.label}` : undefined}>{active?.label ?? 'Points par question'}</h3>
                {active && <div className="notebook-review-tools">
                  {correction && <Button variant="quiet" aria-label="Élève précédent" disabled={locked || !previousCopy}
                    onClick={() => { if (previousCopy && update(current => selectNotebookCopy(current, previousCopy.id), undefined, true)) setSearch(''); }}>‹</Button>}
                  <small>Copie {book.copies.indexOf(active) + 1} sur {book.copies.length}</small>
                  {correction && <Button variant="quiet" aria-label="Élève suivant" disabled={locked || !nextCopy}
                    onClick={() => { if (nextCopy && update(current => selectNotebookCopy(current, nextCopy.id), undefined, true)) setSearch(''); }}>›</Button>}
                </div>}
              </div>
              {active && <div className="voice-notebook-copy-actions">
                <div className="voice-total">
                  <strong>{Object.keys(active.points).length ? number.format(totalWithIndividualBonus(notebookTotal(active), individualBonusPoints(active), results.max, book.bonus?.capped ?? false)) : '—'} / {number.format(results.max)}</strong>
                  <small>{Object.keys(active.points).length < book.questions.length ? 'Total provisoire' : 'Note finale'}</small>
                </div>
                {active.archivedCorrection && onOpenCorrection && openCorrectionIds.has(active.archivedCorrection.id) &&
                  <Button variant="quiet" title="Ouvrir la copie corrigée" aria-label="Ouvrir la copie corrigée" disabled={locked}
                    onClick={() => onOpenCorrection(active.archivedCorrection!.id)}><CopyActionIcon name="open" /></Button>}
                <Button variant="quiet" title="Modifier le nom de l’étudiant" aria-label="Modifier le nom de l’étudiant" disabled={locked}
                  onClick={() => setRenaming({ id: active.id, label: active.label })}>
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
                    strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m14 6 4 4M4 20l5-.9L20 8l-4-4L5 15z" />
                  </svg>
                </Button>
                <Button variant="quiet" title="Supprimer la copie" aria-label="Supprimer la copie" disabled={locked}
                  onClick={() => setCopyToRemove(active.id)}>
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
                    strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5" />
                  </svg>
                </Button>
              </div>}
            </div>
            <section className="voice-notebook-desk" data-configured={micConfigured} data-review={!!correction && display !== 'hidden'} aria-labelledby="voice-notebook-dictation">
              <header className="voice-notebook-desk-heading">
                <div className="voice-notebook-desk-title">
                  <div className="voice-notebook-title-line" data-busy={stage !== null}>
                    <h3 id="voice-notebook-dictation">Dictée des points</h3>
                    {stage && <div className="voice-notebook-live" data-recording={stage === 'recording'} role="status">
                      <span className={stage === 'recording' ? 'voice-notebook-live-announcement' : undefined}>{stage === 'interpreting' && warmup.loading ? 'Préparation du modèle…' : stageLabel[stage]}</span>
                      {stage === 'recording' && pendingRef.current?.recording && <VoiceWaveform stream={pendingRef.current.recording.stream} />}
                      <span className="voice-notebook-timer" aria-hidden="true">{elapsed} s</span>
                    </div>}
                    {message && !message.manual && (message.tone === 'success' || message.tone === 'info') &&
                      <span className="voice-notebook-dictation-feedback" data-tone={message.tone} role="status">
                        {message.tone === 'success' && <span aria-hidden="true">✓</span>}{message.text}
                      </span>}
                  </div>
                  {!stage && <p className="voice-shortcut">
                    Maintenez <kbd>Espace</kbd> pour dicter, relâchez pour terminer. Ex. « A 0, B 2, C 1,165 ».
                  </p>}
                  {stage === 'recording' && held.current && <p>Relâchez Espace pour terminer</p>}
                </div>
                {stage ? <Button variant="quiet" className="voice-notebook-cancel" aria-label="Annuler" title="Annuler la dictée" onClick={cancel}>
                  Annuler
                </Button> : null}
                <Button variant={gradebook || stage === 'recording' ? 'primary' : 'outline'} className="voice-notebook-microphone"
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
                  {!micConfigured && <Button variant="quiet" onClick={onOpenSettings}>Activer la dictée</Button>}
                  {undo && <Button variant="secondary" onClick={undoDictation} disabled={locked}>Annuler la dernière dictée</Button>}
                </div>}
              </header>

              {message && !message.manual && (message.tone === 'error' || message.tone === 'warning') &&
                <StatusNotice tone={message.tone}>{message.text}</StatusNotice>}
            </section>
            {active ? <>
              {correction && <>
                <div className="notebook-review-tools">
                  <strong>Justifications de l’IA</strong>
                  {(['all', 'lost', 'hidden'] as const).map(mode =>
                    <Button key={mode} variant={mode === display ? 'primary' : 'quiet'} aria-pressed={mode === display}
                      onClick={() => setDisplay(mode)}>
                      {mode === 'all' ? 'Toutes' : mode === 'hidden' ? 'Masquer' : 'Points perdus (' + losses.length + ')'}
                    </Button>)}
                  <NotebookPdf book={book} copy={active} key={correction.id} correction={correction} label={active.label} disabled={locked}
                    loadCorrection={loadCorrection} exportPdf={exportPdf}
                    changed={!!active.archivedCorrection?.manualQuestions.length || !!book.scaleRevision ||
                      book.questions.some(q => !correction.snapshot?.rubric.criteria.some(c => c.id === (q.parent?.id ?? q.id)))} />
                </div>
                {filtered && !losses.length && <p role="status">Aucun point perdu sur les questions notées.</p>}
              </>}
              <div ref={questionStart} className="gb-question-start" />
              {selected && <nav aria-label="Accès rapide aux questions" className="ds-action-group gb-question-nav">
                {sections.map(item => <Button key={item.id} variant={selected === item ? 'primary' : 'outline'}
                  aria-label={'Q' + item.number + ' · ' + item.label}
                  aria-pressed={selected === item} onClick={() => navigateQuestion(item.id)}>Q{item.number}</Button>)}
              </nav>}
              <div className="voice-notebook-input-grid">
                {book.questions.map((question, index) => {
                  if (selected && !selected.items.includes(question)) return null;
                  if (filtered && !lostPoints(active, question)) return null;
                  const value = point(active.points, question.id)?.toString().replace('.', ',') ?? '';
                  const inputId = `voice-point-${index}`;
                  const refused = rejectedPoints.find(point =>
                    point.copyId === active.id && point.questionId === question.id && point.maxPoints === question.maxPoints);
                  const state = refused || value === '' && (checkedCopies.has(active.id) || Object.keys(active.points).length > 0) ? 'missing'
                    : writtenPoints.some(point => point.copyId === active.id && point.questionId === question.id) ? 'written' : undefined;
                  const statusLabel = refused ? `Note dictée non appliquée. ${refused.description}` :
                    state === 'missing' ? 'À compléter' : state === 'written' ? 'Saisi par dictée' : undefined;
                  const statusId = statusLabel ? `${inputId}-dictation-status` : undefined;
                  const parent = question.parent;
                  const group = parent && (filtered ? losses.find(q => q.parent?.id === parent.id) === question : book.questions[index - 1]?.parent?.id !== parent.id)
                    ? book.questions.filter(item => item.parent?.id === parent.id) : [];
                  const parentReview = parent && group.length && correction?.snapshot && display !== 'hidden'
                    ? notebookReview(correction.snapshot, active, { ...parent, maxPoints: sumGradeScores(group.map(item => item.maxPoints)) })
                    : undefined;
                  const values = group.flatMap(item => {
                    const score = point(active.points, item.id);
                    return score === undefined ? [] : [score];
                  });
                  return <Fragment key={question.id}>
                    {parent && group.length > 0 && <div className="voice-notebook-question-group">
                      <strong>{parent.numero ? `${parent.numero}. ` : ''}{parent.label}</strong>
                      <span role="status" aria-label={parent.numero ? `Sous-total question ${parent.numero}` : `Sous-total : ${parent.label}`}>
                        {values.length ? number.format(sumGradeScores(values)) : '—'} / {number.format(sumGradeScores(group.map(item => item.maxPoints)))}
                        {values.length < group.length && <small> · {values.length}/{group.length} renseignées</small>}
                      </span>
                      {parentReview?.explanation && <div className="notebook-parent-explanation">
                        {parentReview.explanation}
                      </div>}
                    </div>}
                    <div key={`${active.id}/${index}/${value}`} className="voice-notebook-score" data-voice-score={state}>
                    <Field label={`${question.numero ?? index + 1}. ${question.label}`} labelAdornment={<span className="voice-line-reference" id={inputId + "-voice-reference"} title={`Lettre de dictée : ${notebookVoiceReference(index)}`} aria-hidden="true">{notebookVoiceReference(index)}</span>} htmlFor={inputId} hint={`${isBonus(book,question.id) ? "Bonus · " : ""}Sur ${number.format(question.maxPoints)} ${question.maxPoints === 1 ? 'point' : 'points'}`}>
                      <TextInput id={inputId} inputMode="decimal" defaultValue={value} maxLength={14} disabled={locked} aria-describedby={[inputId + "-voice-reference", statusId].filter(Boolean).join(" ")}
                        onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); studentHeading.current?.focus({ preventScroll: true }); } }}
                        onBlur={(event) => {
                          if (event.currentTarget.value === value) return;
                          if (!enterScore(active.id, question.id, event.currentTarget.value)) event.currentTarget.value = value;
                        }} />
                    </Field>
                    <span className="voice-score-state" id={statusId} title={statusLabel}>
                      {state === 'missing' ? <>{refused ? 'À vérifier' : 'À compléter'}{refused && <span className="visually-hidden">{statusLabel}</span>}</>
                        : value !== '' ? <><span aria-hidden="true">✓</span><span className="visually-hidden">{statusLabel ?? 'Noté'}</span></> : '—'}
                    </span>
                    {correction && display !== 'hidden' && <NotebookExplanation key={correction.id}
                      correction={correction} loadCorrection={loadCorrection} question={question} questions={book.questions}
                      copy={active} disabled={locked} save={enterScore} />}
                  </div></Fragment>;
                })}
              </div>
              {book.individualBonusMax !== undefined && <div className="voice-notebook-input-grid">
                <div className="voice-notebook-score" key={active.id + '/bonus/' + individualBonusPoints(active)}>
                  <Field label={individualBonusLabel} htmlFor="voice-individual-bonus" hint={`Facultatif · jusqu’à ${number.format(book.individualBonusMax)} pt · hors barème`}>
                    <TextInput id="voice-individual-bonus" inputMode="decimal" defaultValue={String(individualBonusPoints(active)).replace('.', ',')} disabled={locked} maxLength={14}
                      onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }}
                      onBlur={event => {
                        const raw = event.currentTarget.value.trim().replace(',', '.');
                        const value = raw === '' ? 0 : /^\d+(?:\.\d{1,3})?$/.test(raw) ? Number(raw) : NaN;
                        if (!update(current => enterIndividualBonus(current, active.id, value), 'Bonus individuel enregistré.')) {
                          event.currentTarget.value = String(individualBonusPoints(active)).replace('.', ',');
                        }
                      }} />
                  </Field>
                </div>
              </div>}
              {gradebook && nextCopy && <Button className="gb-next" disabled={locked} onClick={() => {
                if (update(current => selectNotebookCopy(current, nextCopy.id), undefined, true)) {
                  setSearch('');
                  studentHeading.current?.focus();
                }
              }}>Copie suivante →</Button>}
            </> : <p>Ajoutez ou sélectionnez une copie.</p>}
          </section>
        </div>
      </div>}


    </>}
  </section>}
  </>;
  if (!gradebook) return pages;
  return <NotebookFrame context={context} onReturn={onReturn} actions={notebookActions}
    onChangeCategory={stage === null ? onChangeCategory : undefined}>{pages}</NotebookFrame>;
}
