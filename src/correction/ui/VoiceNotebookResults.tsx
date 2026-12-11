import { useEffect, useId, useRef } from 'react';
import type { VoiceNotebookWorkbookPort } from '../ports/voiceNotebookWorkbook.ts';
import type { VoiceNotebookConnection } from '../ports/voiceNotebook.ts';
import type { Notebook } from '../domain/voiceNotebook.ts';
import { readNotebookBoxPlot, readNotebookDistribution, readNotebookProgress, readNotebookResults, readPreviousNotebookProgress } from '../domain/voiceNotebookResults.ts';
import { VoiceNotebookBoxPlot } from './VoiceNotebookBoxPlot.tsx';
import { VoiceNotebookScaleEditor } from './VoiceNotebookScaleEditor.tsx';
import { VoiceNotebookWorkbook } from './VoiceNotebookWorkbook.tsx';
import './voiceNotebookResults.css';

const number = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
const boundary = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 4 });

export function VoiceNotebookResults({ notebook, title, workbook, connection, onReweight, visible = true }: {
  notebook: Notebook;
  visible?: boolean;
  title: string;
  workbook?: VoiceNotebookWorkbookPort;
  connection?: VoiceNotebookConnection;
  onReweight?: (maximums: ReadonlyMap<string, number>) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  useEffect(() => { if (visible) heading.current?.focus(); }, [visible]);
  const result = readNotebookResults(notebook);
  const bands = readNotebookDistribution(result);
  const boxPlot = readNotebookBoxPlot(result);
  const progress = readNotebookProgress(notebook).filter(entry => entry.completed > 0);
  const past = readPreviousNotebookProgress(notebook).filter(entry => entry.completed > 0);
  const formatScore = (score: number) => `${number.format(score)} / ${number.format(result.max)}`;
  const formatObservation = (entry: (typeof progress)[number]) =>
    `${number.format(entry.total / entry.completed)} / ${number.format(entry.max ?? result.max)} (${entry.completed} ${entry.completed === 1 ? 'copie' : 'copies'})`;

  return <section className="voice-results" aria-labelledby={headingId}>
    <header className="voice-results-heading">
      <div>
        <h2 id={headingId} ref={heading} tabIndex={-1}>Résultats du devoir</h2>
        <p>{title}</p>
      </div>
      {onReweight && <VoiceNotebookScaleEditor questions={notebook.questions} onApply={onReweight} />}
    </header>
    <dl className="voice-results-kpis">
      <div><dt>Copies terminées</dt><dd>{result.completed} / {result.rows.length}</dd></div>
      <div><dt>Moyenne</dt><dd>{result.average === null ? '—' : formatScore(result.average)}</dd></div>
      <div><dt>Écart-type</dt><dd>{result.deviation === null || result.completed < 2 ? '—' : `${number.format(result.deviation)} pt`}</dd></div>
    </dl>
    <section className="voice-notebook-panel voice-results-distribution-panel" aria-labelledby="voice-results-distribution">
      <h3 id="voice-results-distribution">Répartition des notes</h3>
      {!result.completed ? <p>La répartition apparaîtra dès qu’une copie sera entièrement notée.</p> :
        bands.length === 0 ? <p>La répartition n’est pas calculable sur un barème de zéro point.</p> : <>
          <p className="voice-results-caption">Sur {boundary.format(result.max)} points · {result.completed} {result.completed === 1 ? 'copie terminée' : 'copies terminées'}</p>
          <div className="voice-results-charts">
            <div className="voice-results-bands">
              <h4>Copies par tranche</h4>
              <ul className="voice-results-distribution" aria-label="Copies par tranche de note">
                {bands.map(band => <li key={band.from}>
                  <span>{boundary.format(band.from)} à {band.includesUpperBound ? '' : 'moins de '}{boundary.format(band.to)}</span>
                  <span className="voice-results-distribution-track" aria-hidden="true">
                    <span style={{ inlineSize: `${100 * band.count / result.completed}%` }} />
                  </span>
                  <strong>{band.count} {band.count === 1 ? 'copie' : 'copies'}</strong>
                </li>)}
              </ul>
            </div>
            {boxPlot ? <VoiceNotebookBoxPlot summary={boxPlot} max={result.max} /> :
              <p className="voice-results-caption">La boîte à moustaches apparaît à partir de deux copies entièrement notées.</p>}
          </div>
        </>}
    </section>
    <section className="voice-notebook-panel" aria-labelledby="voice-results-copies">
      <h3 id="voice-results-copies">Notes par copie</h3>
      {result.rows.length ? <table className="voice-results-table" aria-labelledby="voice-results-copies">
        <thead><tr><th scope="col">Copie</th><th scope="col">Questions notées</th><th scope="col">Note finale</th></tr></thead>
        <tbody>{result.rows.map(row => <tr key={row.id}>
          <th scope="row">{row.label}</th>
          <td>{row.answered} / {notebook.questions.length}</td>
          <td>{row.total === null ? (row.answered ? 'En cours' : 'À corriger') : formatScore(row.total)}</td>
        </tr>)}</tbody>
      </table> : <p>Aucune copie dans ce devoir.</p>}
    </section>
    {workbook && <VoiceNotebookWorkbook key={notebook.scaleRevision ?? 0} notebook={notebook} connection={connection} port={workbook} />}
    {progress.length > 1 || past.length > 0 ? <details className="voice-results-history">
      <summary>Historique des moyennes</summary>
      {progress.length > 0 && <ol>{progress.map(entry => <li key={entry.revision}>{formatObservation(entry)}</li>)}</ol>}
      {past.length > 0 && <details>
        <summary>Voir les relevés des anciens barèmes</summary>
        <ol>{past.map(entry => <li key={entry.revision}>{formatObservation(entry)}</li>)}</ol>
      </details>}
    </details> : null}
  </section>;
}
