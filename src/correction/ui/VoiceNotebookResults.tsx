import { individualBonusLabel, individualBonusPoints } from '../domain/individualBonus.ts';
import type { ScalePdfPort } from '../ports/scaleJustification.ts';
import { isBonus, bonusMaximum } from '../domain/notebookBonus.ts';
import { NotebookTabs } from './NotebookTabs.tsx';
import { QuestionInsights } from './QuestionInsights.tsx';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Button, TextInput } from '../../shared/ui/design-system/index.ts';
import type { VoiceNotebookWorkbookPort } from '../ports/voiceNotebookWorkbook.ts';
import type { VoiceNotebookConnection } from '../ports/voiceNotebook.ts';
import type { Notebook } from '../domain/voiceNotebook.ts';
import { questionSuccessRates, readNotebookBoxPlot, readNotebookDistribution, readNotebookProgress, readNotebookResults, readPreviousNotebookProgress } from '../domain/voiceNotebookResults.ts';
import { VoiceNotebookBoxPlot } from './VoiceNotebookBoxPlot.tsx';
import { VoiceNotebookScaleEditor } from './VoiceNotebookScaleEditor.tsx';
import { notebookSummary, type NotebookJob } from '../domain/notebookSummary.ts';
import { VoiceNotebookWorkbook } from './VoiceNotebookWorkbook.tsx';
import './voiceNotebookResults.css';

const number = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 });
const boundary = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 4 });

export function VoiceNotebookResults({ pendingJobs = [], gradebook, date, onCopies, onRubric, notebook, title, workbook, scalePdf, connection, onReweight, onSelectCopy, onOpenCorrection, openCorrectionIds, onReturn, excelRequest, initialAdjustment, visible = true }: {
  pendingJobs?: readonly NotebookJob[];
  gradebook?: boolean;
  date?: ReactNode;
  onCopies?: () => void;
  onRubric?: () => void;
  notebook: Notebook;
  visible?: boolean;
  onReturn?: () => void;
  onSelectCopy?: (id: string) => void;
  onOpenCorrection?: (id: string) => void;
  openCorrectionIds?: ReadonlySet<string>;
  excelRequest?: boolean;
  initialAdjustment?: boolean;
  title: string;
  workbook?: VoiceNotebookWorkbookPort;
  scalePdf?: ScalePdfPort;
  connection?: VoiceNotebookConnection;
  onReweight?: (maximums: ReadonlyMap<string, number>, preview?: Notebook) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  const [statistics, setStatistics] = useState(Boolean(initialAdjustment));
  const [openAdjustment, setOpenAdjustment] = useState(Boolean(initialAdjustment));
  function showResults() { setOpenAdjustment(false); setStatistics(false); }
  const statsHeading = useRef<HTMLHeadingElement>(null);
  const statsButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (statistics) statsHeading.current?.focus();
  }, [statistics]);
  useEffect(() => { if (visible && !excelRequest) heading.current?.focus(); }, [visible, excelRequest]);
  const result = readNotebookResults(notebook);
  const { count } = notebookSummary(notebook, result, pendingJobs);
  const [query, setQuery] = useState('');
  const matching = result.rows.filter(row => row.label.toLocaleLowerCase('fr').includes(query.trim().toLocaleLowerCase('fr')));
  const bands = readNotebookDistribution(result);
  const boxPlot = readNotebookBoxPlot(result);
  const completedScores = gradebook ? result.rows.flatMap(row => row.total === null ? [] : [row.total]) : [];
  const scoreRange = completedScores.reduce<{ min: number; max: number } | null>((range, value) =>
    range ? { min: Math.min(range.min, value), max: Math.max(range.max, value) } : { min: value, max: value }, null);
  const completedCopies = gradebook ? notebook.copies.filter(copy =>
    notebook.questions.every(question => Object.hasOwn(copy.points, question.id))) : [];
  const rates = questionSuccessRates(notebook);
  const median = boxPlot?.median ?? (result.completed === 1 ? result.average : null);
  const progress = readNotebookProgress(notebook).filter(entry => entry.completed > 0);
  const past = readPreviousNotebookProgress(notebook).filter(entry => entry.completed > 0);
  const formatScore = (score: number) => `${number.format(score)} / ${number.format(result.max)}`;
  const formatObservation = (entry: (typeof progress)[number]) =>
    `${number.format(entry.total / entry.completed)} / ${number.format(entry.max ?? result.max)} (${entry.completed} ${entry.completed === 1 ? 'copie' : 'copies'})`;

  return <>
    {gradebook && <NotebookTabs active="stats" onCopies={onCopies} onEntry={onReturn} onRubric={onRubric} onStats={showResults} />}
    {statistics && <section className="voice-results" aria-label="Statistiques détaillées">
      <div className="ds-action-group">
        <Button variant="quiet" onClick={() => {
          showResults();
          requestAnimationFrame(() => statsButton.current?.focus());
        }}>← Retour aux résultats</Button>
      </div>
      <section className="voice-notebook-panel">
        <h2 tabIndex={-1} ref={statsHeading}>Statistiques détaillées · {title}</h2>
        <p>{result.completed} copies terminées · Barème sur {boundary.format(result.max)} points{notebook.bonus && " + " + number.format(bonusMaximum(notebook)) + " pts bonus"}</p>
        {boxPlot ? <VoiceNotebookBoxPlot summary={boxPlot} max={Math.max(result.max,boxPlot.maximum)} /> :
          <p>La boîte à moustaches nécessite deux copies terminées et un barème positif.</p>}
      </section>
      {onReweight ? <VoiceNotebookScaleEditor key={notebook.assignmentId} notebook={notebook} title={title} scalePdf={scalePdf} onApply={onReweight} initiallyOpen={openAdjustment}
        renderLauncher={(simulate,bonus) => <QuestionInsights bonus={bonus} notebook={notebook} simulate={simulate} />} /> :
        <QuestionInsights notebook={notebook} />}
    </section>}
    <div hidden={statistics}>
    <section className="voice-results" aria-labelledby={headingId}>
    <header className="voice-results-toolbar">
      <div className={gradebook ? 'gb-title' : undefined}><h2 id={headingId} ref={heading} tabIndex={-1}><span>{title}</span>{!gradebook && ' · Résultats du devoir'}</h2>
        {date}</div>
      {!gradebook && onReturn && <Button variant="quiet" onClick={onReturn}>← Retour au carnet</Button>}
      {workbook && <VoiceNotebookWorkbook pendingCopies={pendingJobs.length} onCopies={onCopies} excelRequest={excelRequest} visible={visible} key={notebook.scaleRevision ?? 0}
        notebook={notebook} connection={connection} port={workbook} />}
    </header>
    <dl className={gradebook ? 'voice-results-kpis gb-stat-cards' : 'voice-results-kpis'}>
      <div><dt>{gradebook ? 'Copies corrigées' : 'Copies terminées'}</dt><dd>{result.completed} / {count}</dd></div>
      <div><dt>{gradebook ? `Moyenne sur ${number.format(result.max)}` : 'Moyenne'}</dt>
        <dd>{result.average === null ? '—' : gradebook ? number.format(result.average) : formatScore(result.average)}</dd></div>
      {!gradebook && <div><dt>Médiane</dt><dd>{median === null ? '—' : formatScore(median)}</dd></div>}
      <div><dt>Écart-type</dt><dd>{result.deviation === null || result.completed < 2 ? '—' : `${number.format(result.deviation)} pt`}</dd></div>
      {gradebook && <div><dt>Notes sur {number.format(result.max)}</dt><dd>{scoreRange === null ? '—' :
        scoreRange.min === scoreRange.max ? number.format(scoreRange.min) : `${number.format(scoreRange.min)} à ${number.format(scoreRange.max)}`}</dd></div>}
    </dl>
    {gradebook && <section className="voice-notebook-panel" aria-labelledby="voice-question-rates">
      <div className="voice-chart-heading">
        <h3 id="voice-question-rates">Résultats par question</h3>
        {onReweight && <VoiceNotebookScaleEditor key={notebook.assignmentId} notebook={notebook} title={title} scalePdf={scalePdf} onApply={onReweight} />}
      </div>
      <p>{result.completed ? `Calculés sur ${result.completed} ${result.completed === 1 ? 'copie entièrement corrigée' : 'copies entièrement corrigées'}.`
        : 'Les résultats apparaîtront dès qu’une copie sera entièrement corrigée.'}</p>
      <div className="voice-results-scroll" tabIndex={0} role="region" aria-label="Résultats par question">
        <table className="voice-results-table gb-question-results">
          <thead><tr><th scope="col">Question</th><th scope="col">Part des points obtenus</th><th scope="col">Moyenne</th><th scope="col">Réussite</th></tr></thead>
          <tbody>{notebook.questions.map(({ id, label, numero, maxPoints }, index) => {
            const percent = rates[index].percent;
            const average = completedCopies.length ? completedCopies.reduce((sum, copy) => sum + copy.points[id], 0) / completedCopies.length : null;
            return <tr key={id}><th scope="row">{numero ?? `Q${index + 1}`} · {label}</th>
              <td><span className="voice-results-distribution-track" aria-hidden="true"><span style={{ inlineSize: `${percent ?? 0}%` }} /></span></td>
              <td>{average === null ? '—' : `${number.format(average)} / ${number.format(maxPoints)}`}</td>
              <td><strong>{percent === null ? '—' : `${percent} %`}</strong></td></tr>;
          })}</tbody>
        </table>
      </div>
    </section>}
    <div className="voice-chart-pair">
    <section className="voice-notebook-panel voice-results-distribution-panel" aria-labelledby="voice-results-distribution">
      <div className="voice-chart-heading">
        <h3 id="voice-results-distribution">Répartition des notes</h3>
        <Button variant="quiet" ref={statsButton} onClick={() => setStatistics(true)}>Statistiques détaillées →</Button>
      </div>
      {!result.completed ? <p>La répartition apparaîtra dès qu’une copie sera entièrement notée.</p> :
        bands.length === 0 ? <p>La répartition n’est pas calculable sur un barème de zéro point.</p> : <>
              <ul className="voice-results-distribution" aria-label="Copies par tranche de note">
                {bands.map(band => <li key={band.from}>
                  <span>{boundary.format(band.from)} à {band.includesUpperBound ? '' : 'moins de '}{boundary.format(band.to)}</span>
                  <span className="voice-results-distribution-track" aria-hidden="true">
                    <span style={{ inlineSize: `${100 * band.count / result.completed}%` }} />
                  </span>
                  <strong>{band.count} {band.count === 1 ? 'copie' : 'copies'}</strong>
                </li>)}
              </ul>
        </>}
    </section>
    {!gradebook && <section className="voice-notebook-panel" aria-labelledby="voice-question-rates">
      <div className="voice-chart-heading">
        <h3 id="voice-question-rates">Réussite par question</h3>
        {onReweight && <VoiceNotebookScaleEditor key={notebook.assignmentId} notebook={notebook} title={title} scalePdf={scalePdf} onApply={onReweight} />}
      </div>
      <p className="visually-hidden">Part moyenne des points obtenus sur les copies terminées.</p>
      <ul className="voice-results-distribution">
        {rates.map(({ id, label, percent }) => <li key={id} data-rate={percent === null ? undefined : percent >= 70 ? 'high' : percent >= 50 ? 'middle' : 'low'}>
          <span>{label}</span>
          <span className="voice-results-distribution-track" aria-hidden="true">
            <span style={{ inlineSize: `${percent ?? 0}%` }} />
          </span>
          <strong>{percent === null ? '—' : `${percent} %`}</strong>
        </li>)}
      </ul>
    </section>}
    </div>
    <section className="voice-notebook-panel" aria-labelledby="voice-results-copies">
      <div className="voice-results-heading">
        <h3 id="voice-results-copies">Notes par copie</h3>
        <TextInput type="search" aria-label="Rechercher un élève" placeholder="Rechercher un élève"
          value={query} onChange={event => setQuery(event.target.value)} />
      </div>
      {matching.length ? <div className="voice-results-scroll" tabIndex={0} role="region" aria-label="Détail des notes">
        <table className="voice-results-table" aria-labelledby="voice-results-copies">
          <thead><tr><th scope="col">Copie</th>
            {notebook.questions.map((question, index) => <th key={question.id} scope="col" title={question.label}
              aria-label={`${question.label} sur ${question.maxPoints}${isBonus(notebook,question.id) ? " bonus" : ""}`}>{isBonus(notebook,question.id) && "Bonus "}{question.numero ?? `Q${index + 1}`} / {boundary.format(question.maxPoints)}</th>)}
            {notebook.individualBonusMax !== undefined && <th scope="col">{individualBonusLabel} / {boundary.format(notebook.individualBonusMax)}</th>}
            <th scope="col">Questions notées</th><th scope="col">Note finale</th></tr></thead>
          <tbody>{matching.map(row => {
            const copy = notebook.copies.find(item => item.id === row.id)!;
            return <tr key={row.id}>
              <th scope="row">{onSelectCopy ? <Button variant="quiet" onClick={() => onSelectCopy(row.id)}>{row.label}</Button> : row.label}
                {copy.archivedCorrection && onOpenCorrection && openCorrectionIds?.has(copy.archivedCorrection.id) &&
                  <Button variant="quiet" aria-label={`Ouvrir la copie corrigée de ${row.label}`}
                    onClick={() => onOpenCorrection(copy.archivedCorrection!.id)}>Copie corrigée</Button>}
              </th>
              {notebook.questions.map(({ id }) => <td key={id}>{Object.hasOwn(copy.points, id) ? boundary.format(copy.points[id]) : '—'}</td>)}
              {notebook.individualBonusMax !== undefined && <td>{boundary.format(individualBonusPoints(copy))}</td>}
              <td>{row.answered} / {notebook.questions.length}</td>
              <td>{row.total === null ? (row.answered ? 'En cours' : 'À corriger') : formatScore(row.total)}</td>
            </tr>;
          })}</tbody>
        </table>
      </div> : <p>{result.rows.length ? 'Aucun élève trouvé.' : 'Aucune copie dans ce devoir.'}</p>}
    </section>

    {progress.length > 1 || past.length > 0 ? <details className="voice-results-history">
      <summary>Historique des moyennes</summary>
      {progress.length > 0 && <ol>{progress.map(entry => <li key={entry.revision}>{formatObservation(entry)}</li>)}</ol>}
      {past.length > 0 && <details>
        <summary>Voir les relevés des anciens barèmes</summary>
        <ol>{past.map(entry => <li key={entry.revision}>{formatObservation(entry)}</li>)}</ol>
      </details>}
    </details> : null}
  </section>
  </div>
  </>;
}
