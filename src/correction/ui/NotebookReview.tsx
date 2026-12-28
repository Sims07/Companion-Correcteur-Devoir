import { useEffect, useRef, useState } from 'react';
import { Button, Dialog, TextInput } from '../../shared/ui/design-system/index.ts';
import { sumGradeScores } from '../../shared/domain/scorePrecision.ts';
import { copyPdfRubricRows, restoreCopyAnnotations } from '../domain/copyAnnotationFeature.ts';
import type { LocalCorrection, ArchivedImage } from '../domain/localCorrection.ts';
import { lostPoints, notebookReview } from '../domain/notebookReview.ts';
import { bonusPdfSummary } from '../domain/notebookBonus.ts';
import type { Notebook, NotebookCopy, NotebookQuestion } from '../domain/voiceNotebook.ts';
import type { CopyAnnotationPdfInput } from '../ports/correctionWorkspace.ts';

export interface ReviewServices {
  loadCorrection?: (id: string) => Promise<LocalCorrection | null>;
  exportPdf?: (input: CopyAnnotationPdfInput) => Promise<Blob>;
}
type Archive = ReviewServices & { correction: LocalCorrection; disabled: boolean };
const format = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 4 }).format;

async function readPages({ correction, loadCorrection }: Archive) {
  const full = correction.imagesDeferred ? await loadCorrection?.(correction.id) : correction;
  if (full?.id !== correction.id || !full.snapshot?.images.length) throw new Error('Pages indisponibles');
  return full.snapshot;
}

export function NotebookPdf(props: Archive & { changed: boolean; label: string; book?: Notebook; copy?: NotebookCopy }) {
  const summary = props.book && props.copy && bonusPdfSummary(props.book,props.copy);
  const archived = props.changed && !summary;
  const [status, setStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function download() {
    if (!props.exportPdf || pending.current) return;
    const task = new AbortController();
    pending.current = task;
    setStatus('loading');
    try {
      const snapshot = await readPages(props);
      if (task.signal.aborted) return;
      const annotations = restoreCopyAnnotations(snapshot.copyAnnotations, snapshot.review);
      const blob = await props.exportPdf({
        assignmentTitle: snapshot.assignmentTitle, studentLabel: props.label, finalized: true,
        appreciation: '', images: snapshot.images, annotations, annotationCriterionPages: snapshot.proposal.criteria,
        rubricRows: copyPdfRubricRows(snapshot.rubric, snapshot.review, annotations),
        score: sumGradeScores(snapshot.review.map(row => row.teacherPoints)), maximum: snapshot.maximumPoints, ...summary,
      });
      if (task.signal.aborted) return;
      const link = document.createElement('a');
      const url = URL.createObjectURL(blob);
      link.href = url;
      link.download = props.label.replace(/[<>:"/\\|?*]/gu, '-') + '-corrigee.pdf';
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setStatus('done');
    } catch {
      if (!task.signal.aborted) setStatus('error');
    } finally {
      if (pending.current === task) pending.current = null;
    }
  }
  if (!props.exportPdf) return null;
  return <div className="notebook-review-tools">
    <Button variant="secondary" disabled={props.disabled || status === 'loading'} onClick={() => void download()}>
      {archived ? 'Exporter le PDF archivé' : 'Exporter le PDF'}
    </Button>
    {summary && <small>Note du carnet avec bonus et correction initiale.</small>}
    {archived && <small>Le PDF reprend la correction validée avant les modifications du carnet.</small>}
    {status === 'loading' && <><span role="status">Préparation du PDF…</span>
      <Button variant="quiet" onClick={() => { pending.current?.abort(); pending.current = null; setStatus('idle'); }}>Annuler</Button></>}
    {status === 'error' && <span role="alert">PDF indisponible. Vérifiez les pages puis réessayez.</span>}
    {status === 'done' && <span role="status">Téléchargement lancé.</span>}
  </div>;
}

type Details = Archive & {
  copy: NotebookCopy;
  question: NotebookQuestion;
  questions: NotebookQuestion[];
  save: (copyId: string, questionId: string, value: string) => boolean;
};

export function NotebookExplanation(props: Details) {
  const [open, setOpen] = useState(false);
  const { question, copy, correction } = props;
  if (!correction.snapshot) return null;
  const detail = notebookReview(correction.snapshot, copy, question);
  if (!detail.available) return null;
  const explanation = <>
    {detail.edited && <strong>Note modifiée. </strong>}
    {(detail.edited || detail.maximum !== question.maxPoints) && detail.proposed !== undefined &&
      <span>Proposition IA initiale : {format(detail.proposed)} / {format(detail.maximum ?? question.maxPoints)}. </span>}
    {detail.explanation ?? 'Justification indisponible.'}
    {detail.comment && <p>Commentaire du professeur : {detail.comment}</p>}
  </>;
  return <div className="notebook-explanation">
    <div>{explanation}</div>
    <div className="notebook-review-tools">
      {lostPoints(copy, question) && <strong>−{format(question.maxPoints - copy.points[question.id])} pts</strong>}
      <Button variant="quiet" disabled={props.disabled} onClick={() => setOpen(true)}>Voir sur la copie</Button>
    </div>
    {open && <PageReview {...props} start={detail.page} onClose={() => setOpen(false)}>{explanation}</PageReview>}
  </div>;
}

function PageReview({ start, children, onClose, ...props }: Details & {
  start?: number; children: React.ReactNode; onClose: () => void;
}) {
  const { question, copy, questions, correction, loadCorrection, disabled } = props;
  const [images, setImages] = useState<ArchivedImage[]>();
  const [attempt, setAttempt] = useState(0);
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [edit, setEdit] = useState<string>();
  const [error, setError] = useState(false);
  useEffect(() => {
    let closed = false;
    readPages({ correction, loadCorrection, disabled }).then(snapshot => {
      if (closed) return;
      setImages(snapshot.images);
      setIndex(start && start >= 1 && start <= snapshot.images.length && Number.isInteger(start) ? start - 1 : 0);
    }).catch(() => { if (!closed) setImages([]); });
    return () => { closed = true; };
  }, [correction, loadCorrection, disabled, start, attempt]);
  const image = images?.[index];
  const siblings = question.parent ? questions.filter(item => item.parent?.id === question.parent?.id) : [question];
  return <Dialog size="viewer" title={question.label} subtitle={copy.label} onClose={onClose}
    actions={<><Button variant="secondary" onClick={onClose}>Retour au carnet</Button>
      {edit === undefined ? <Button disabled={disabled} onClick={() => setEdit(String(copy.points[question.id] ?? '').replace('.', ','))}>Modifier la note</Button>
        : <Button disabled={disabled} onClick={() => {
          if (props.save(copy.id, question.id, edit)) onClose();
          else setError(true);
        }}>Enregistrer la note</Button>}</>}>
    <div className="notebook-comparison">
      <div>
        {question.parent && <h3>{question.parent.label}</h3>}
        {siblings.map(item => <p key={item.id} aria-current={item.id === question.id}>
          {item.label} · {Object.hasOwn(copy.points, item.id) ? format(copy.points[item.id]) : '—'} / {format(item.maxPoints)}
        </p>)}
        <h3>Justification de l’IA</h3>
        <div>{children}</div>
        {edit !== undefined && <label>Note sur {format(question.maxPoints)}
          <TextInput inputMode="decimal" value={edit} onChange={event => setEdit(event.target.value)} />
        </label>}
        {error && <p role="alert">Note non enregistrée. Vérifiez les points et le maximum.</p>}
      </div>
      <div>
        {!images ? <p role="status">Ouverture de la copie…</p> : image ? <>
          <div className="notebook-review-tools">
            <Button variant="quiet" disabled={!index} onClick={() => setIndex(index - 1)}>Page précédente</Button>
            <span role="status">Page {index + 1} sur {images.length}</span>
            <Button variant="quiet" disabled={index + 1 >= images.length} onClick={() => setIndex(index + 1)}>Page suivante</Button>
            <Button variant="secondary" onClick={() => setZoom(!zoom)}>{zoom ? 'Réduire' : 'Agrandir'}</Button>
          </div>
          {images.length > 1 && (!start || start > images.length) && <small>Page de la réponse non précisée.</small>}
          <div className="notebook-page"><img data-zoom={zoom} alt={copy.label + ' · page ' + (index + 1)}
            src={'data:' + image.mimeType + ';base64,' + image.base64} /></div>
        </> : <><p role="alert">Pages indisponibles.</p><Button onClick={() => { setImages(undefined); setAttempt(attempt + 1); }}>Réessayer</Button></>}
      </div>
    </div>
  </Dialog>;
}
