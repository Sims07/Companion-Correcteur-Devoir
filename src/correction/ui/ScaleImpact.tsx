import { readNotebookDistribution, readNotebookResults } from '../domain/voiceNotebookResults.ts';
import { useState } from 'react';
import { Button } from '../../shared/ui/design-system/index.ts';
import type { Notebook } from '../domain/voiceNotebook.ts';
import { compareScales, scaleImpact } from '../domain/scaleImpact.ts';

const fmt = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format;

const fine = new Intl.NumberFormat('fr-FR',{minimumFractionDigits:3,maximumFractionDigits:3}).format;

export function ScaleImpact({ notebook, changes, preview }: { preview?: Notebook; notebook: Notebook; changes: ReadonlyMap<string, number> }) {
  const { before, after, rows, losses, gains, stable } = preview ? compareScales(notebook, preview) : scaleImpact(notebook, changes);
  const [filter,setFilter] = useState<'all'|'down'|'up'|'same'>('all');
  const filtered = { all:rows, down:losses, up:gains, same:rows.filter(r => !r.delta) }[filter];
  const previous = preview && readNotebookDistribution(readNotebookResults(notebook));
  const distribution = preview && readNotebookDistribution(readNotebookResults(preview));
  const delta = after.average - before.average;
  if (!rows.length) return <p>La comparaison nécessite une copie terminée et un barème initial positif.</p>;
  return <><section className="scale-impact">
    <h3>Impact sur {rows.length} {rows.length === 1 ? 'copie terminée' : 'copies terminées'}</h3>
    <div className="scale-average" aria-live="polite">Moyenne sur 20
      <strong>{fmt(before.average)} → {fmt(after.average)} ({delta > 0 ? '+' : ''}{fmt(delta)})</strong>
    </div>
    <table><thead><tr><th>Sur 20</th><th>Avant</th><th>Après</th></tr></thead>
      <tbody>
        <tr><th>Médiane</th><td>{fmt(before.median)}</td><td>{fmt(after.median)}</td></tr>
        <tr><th>Écart-type</th><td>{before.deviation === null ? '—' : fmt(before.deviation)}</td>
          <td>{after.deviation === null ? '—' : fmt(after.deviation)}</td></tr>
        <tr><th>Notes ≥ 10</th><td>{before.passed}</td><td>{after.passed}</td></tr>
        {previous && distribution?.map((band,i) => <tr key={i}>
          <th>{i === 3 ? '15 et plus' : (5*i) + ' à moins de ' + (5*i+5)}</th>
          <td>{previous[i].count}</td><td>{band.count}</td>
        </tr>)}
      </tbody>
    </table>
    <div className="scale-bar" aria-hidden="true">
      <span style={{ flex: gains.length }} /><span style={{ flex: stable }} /><span style={{ flex: losses.length }} />
    </div>
    <div>{gains.length} en hausse · {stable} sans changement · {losses.length} en baisse</div>
  </section>
  <details className="copy-impact" onToggle={event => {
    if (event.currentTarget.open) event.currentTarget.scrollIntoView({ block:'start' });
  }}>
    <summary>Détail par copie · {rows.length} {rows.length === 1 ? 'note' : 'notes'} sur 20</summary>
    <div className="ds-action-group">
      {([['all','Toutes',rows.length],['down','En baisse',losses.length],['up','En hausse',gains.length],
        ['same','Sans changement',stable]] as const).map(([key,label,count]) =>
        <Button key={key} variant="secondary" aria-pressed={filter === key}
          onClick={() => setFilter(key)}>{label} ({count})</Button>)}
    </div>
    <table aria-label="Comparaison des notes sur 20">
      <thead><tr><th>Copie</th><th>Avant</th><th>Après</th><th>Écart</th></tr></thead>
      <tbody>{filtered.map(({id,label,score,next,delta}) => {
        const precise = Math.round(score*1000) !== Math.round(score*100)*10 || Math.round(next*1000) !== Math.round(next*100)*10 || delta !== 0 && (fmt(score) === fmt(next) || Math.abs(delta) < 0.005);
        const format = precise ? fine : fmt;
        return <tr key={id}>
          <th scope="row">{label}{score >= 10 && next < 10 && <small className="scale-warning">Passe sous 10/20</small>}</th>
          <td>{format(score)}</td><td>{format(next)}</td>
          <td className={delta < 0 ? 'scale-warning' : delta > 0 ? 'target-gain' : ''}>
            {delta === 0 ? '—' : (delta > 0 ? '+' : '−') + (Math.abs(delta) < 0.0005 ? '< 0,001' : format(Math.abs(delta)))}
          </td>
        </tr>;
      })}</tbody>
    </table>
    {!filtered.length && <p>Aucune copie dans cette catégorie.</p>}
    {rows.some(r => r.delta && fmt(r.score) === fmt(r.next)) &&
      <small>Les écarts sont calculés avant arrondi sur 20. Une troisième décimale permet de voir les petites variations.</small>}
  </details></>;
}
