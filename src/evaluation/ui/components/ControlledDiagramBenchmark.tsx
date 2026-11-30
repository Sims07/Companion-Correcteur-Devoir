import { useMemo } from 'react';
import { Button } from '../../../shared/ui/design-system/index.ts';
import type { DiagramLabArchiveEntry } from '../../domain/diagramLabHistory.ts';
import { buildDiagramBenchmarkRows, CONTROLLED_DIAGRAM_CONCURRENCY } from '../../domain/radarControlledBenchmark.ts';
import { scienceMethods, type ScienceMethod } from '../../domain/radarTimeline.ts';

const format = (value: number | null) => value === null ? '—' : value.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
const seconds = (value: number | null) => format(value === null ? null : value / 1000);

export function ControlledDiagramBenchmark({ entries, disabled, onRun }: {
  entries: readonly DiagramLabArchiveEntry[];
  disabled: boolean;
  onRun: (compareFacts: boolean) => void;
}) {
  const rows = useMemo(() => buildDiagramBenchmarkRows(entries)
    .filter(row => row.comparisonId)
    .sort((a, b) => b.date.localeCompare(a.date)), [entries]);
  const latest = rows[0];
  const comparison = latest ? rows.filter(row => row.comparisonId === latest.comparisonId) : [];
  return <section aria-labelledby="controlled-diagram-title">
    <h3 id="controlled-diagram-title">Benchmark contrôlé A/B/C</h3>
    <p>Trois passages par copie et par méthode, avec le même profil local, sans zoom et avec {CONTROLLED_DIAGRAM_CONCURRENCY} workers. Le serveur gère son cache.</p>
    <div className="radar-method-launch-actions">
      <Button disabled={disabled} onClick={() => onRun(false)}>Comparer le batch et l’hybride</Button>
      <Button variant="secondary" disabled={disabled} onClick={() => onRun(true)}>Tester les attendus élémentaires du titre</Button>
    </div>
    {comparison.length > 0 && <>
      <p>Dernier benchmark · {latest!.profileName} · {latest!.model} · protocole v{latest!.protocolVersion}</p>
      <div className="radar-benchmark-table">
        <table>
          <caption>Notes complètes, échecs et temps par méthode et par copie</caption>
          <thead><tr>
            <th scope="col">Méthode / copie</th><th scope="col">Notes / essais</th><th scope="col">Échecs</th>
            <th scope="col">Points partiels corrects</th><th scope="col">Erreur absolue /10</th>
            <th scope="col">Biais moyen /10</th><th scope="col">Médiane (s)</th><th scope="col">P95 (s)</th>
            <th scope="col">Copies à vérifier</th><th scope="col">Appels de relecture</th>
          </tr></thead>
          <tbody>{comparison.flatMap(row => {
            const label = row.diagramFacts === 'first-pass' ? 'Batch avec attendus'
              : row.diagramFacts === 'targeted-review' ? 'Batch avec attendus et relecture'
                : scienceMethods[row.method as ScienceMethod]?.label ?? row.method;
            return [{ ...row, caseId: 'Toutes' }, ...row.cases].map(item => <tr key={row.id + ':' + item.caseId}>
              <th scope="row">{label} · {item.caseId}</th>
              <td>{item.completeGrades}/{item.attempts}</td><td>{item.failed}</td>
              <td>{item.expectedPartial ? item.correctPartial + '/' + item.expectedPartial : '—'}</td>
              <td>{format(item.meanAbsoluteError)}</td><td>{format(item.meanBias)}</td>
              <td>{seconds(item.medianMs)}</td><td>{seconds(item.p95Ms)}</td><td>{item.teacherReviewRuns}</td><td>{item.factReviewCalls}</td>
            </tr>);
          })}</tbody>
        </table>
      </div>
      <p>Les temps portent sur les notes complètes et incluent les reprises automatiques.</p>
    </>}
  </section>;
}
