import type { Notebook } from '../domain/voiceNotebook.ts';
import { scaleImpact } from '../domain/scaleImpact.ts';

const fmt = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format;

export function ScaleImpact({ notebook, changes }: { notebook: Notebook; changes: ReadonlyMap<string, number> }) {
  const { before, after, rows, losses, gains, stable } = scaleImpact(notebook, changes);
  const delta = after.average - before.average;
  if (!rows.length) return <p>La comparaison nécessite une copie terminée et un barème initial positif.</p>;
  return <section className="scale-impact">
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
      </tbody>
    </table>
    <div className="scale-bar" aria-hidden="true">
      <span style={{ flex: gains.length }} /><span style={{ flex: stable }} /><span style={{ flex: losses.length }} />
    </div>
    <div>{gains.length} en hausse · {stable} sans changement · {losses.length} en baisse</div>
    {losses.length > 0 && <details className="scale-warning"><summary>Voir les notes en baisse ({losses.length})</summary>
      {losses.map(row => <div key={row.id}>{row.label} · {fmt(row.score)} → {fmt(row.next)}
        {row.score >= 10 && row.next < 10 && ' · Passe sous 10/20'}</div>)}
    </details>}
    <details><summary>Détail par copie</summary>
      {rows.map(row => <div key={row.id}>{row.label} · {fmt(row.score)} → {fmt(row.next)}</div>)}
    </details>
  </section>;
}
