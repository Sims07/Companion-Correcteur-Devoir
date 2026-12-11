import { useEffect, useRef } from 'react';
import type { Notebook } from '../domain/voiceNotebook.ts';
import { readNotebookProgress, readNotebookResults, readPreviousNotebookProgress } from '../domain/voiceNotebookResults.ts';
import { VoiceNotebookScaleEditor } from './VoiceNotebookScaleEditor.tsx';
import './voiceNotebookResults.css';

const number = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });

export function VoiceNotebookResults({ notebook, title, onReweight }: {
  notebook: Notebook;
  title: string;
  onReweight?: (maximums: ReadonlyMap<string, number>) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const result = readNotebookResults(notebook);
  const progress = readNotebookProgress(notebook);
  const past = readPreviousNotebookProgress(notebook).filter(entry => entry.completed > 0);
  const last = progress.at(-1);
  const first = progress[0];
  const formatScore = (score: number) => `${number.format(score)} / ${number.format(result.max)}`;
  const formatObservation = (entry: (typeof progress)[number]) =>
    entry.completed ? formatScore(entry.total / entry.completed) : 'aucune copie notée';
  const visibleProgress = progress.length > 1 && result.max > 0;
  const x = (index: number) => 46 + index * 580 / (progress.length - 1);
  const y = (score: number) => 126 - score * 112 / result.max;

  return <section className="voice-results" aria-labelledby="voice-notebook-title">
    <header>
      <h2 id="voice-notebook-title" ref={heading} tabIndex={-1}>Résultats du devoir</h2>
      <p>{title}</p>
    </header>
    <dl className="voice-results-kpis">
      <div><dt>Copies terminées</dt><dd>{result.completed} / {result.rows.length}</dd></div>
      <div><dt>Moyenne</dt><dd>{result.average === null ? '—' : formatScore(result.average)}</dd></div>
      <div><dt>Écart-type</dt><dd>{result.deviation === null || result.completed < 2 ? '—' : `${number.format(result.deviation)} pt`}</dd></div>
    </dl>
    {onReweight && <VoiceNotebookScaleEditor questions={notebook.questions} onApply={onReweight} />}
    <section className="voice-notebook-panel" aria-labelledby="voice-results-trend">
      <h3 id="voice-results-trend">Évolution de la moyenne</h3>
      {visibleProgress && first && last ? <>
        <p>De {formatObservation(first)} à {formatObservation(last)}, sur {progress.length} relevés.</p>
        <svg className="voice-results-chart" viewBox="0 0 640 140" aria-hidden="true">
          <path className="voice-results-chart-guides" d="M46 14H626 M46 70H626 M46 126H626" />
          <text x="40" y="18" textAnchor="end">{number.format(result.max)}</text>
          <text x="40" y="130" textAnchor="end">0</text>
          {progress.map((entry, index) => {
            const previous = progress[index - 1];
            if (!entry.completed) return null;
            const score = entry.total / entry.completed;
            return <g key={entry.revision}>
              {previous?.completed ? <line x1={x(index - 1)} y1={y(previous.total / previous.completed)} x2={x(index)} y2={y(score)} /> : null}
              <circle cx={x(index)} cy={y(score)} r={progress.length > 28 ? 2 : 3.5} />
            </g>;
          })}
        </svg>
        <details>
          <summary>Voir les relevés</summary>
          <ol>{progress.map(entry => <li key={entry.revision}>{formatObservation(entry)} ({entry.completed} {entry.completed === 1 ? 'copie' : 'copies'})</li>)}</ol>
        </details>
      </> : <p>{result.max === 0 && last ? 'Le barème de ce carnet est sur zéro point.' : last ? 'Premier relevé enregistré. La courbe apparaîtra quand le résultat de la classe évoluera.' : 'La moyenne apparaîtra dès qu’une copie sera entièrement notée.'}</p>}
      {past.length > 0 && <details>
        <summary>Voir les relevés des anciens barèmes</summary>
        <ol>{past.map(entry => <li key={entry.revision}>
          {number.format(entry.total / entry.completed)} / {number.format(entry.max ?? result.max)} ({entry.completed} {entry.completed === 1 ? 'copie' : 'copies'})
        </li>)}</ol>
      </details>}
      <p className="voice-results-caption">Seules les copies entièrement notées entrent dans le calcul.</p>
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
  </section>;
}
