import { gradingFailureLabels, gradingStopLabels } from '../../shared/domain/gradingDiagnostics.ts';
import { useEffect, useMemo, useState } from 'react';
import { useNetworkOperations } from './BrowserOperationsContext.tsx';
import { AiWaveTimeline } from '../../shared/ui/components/AiWaveTimeline.tsx';
import { downloadJson } from '../../shared/ui/downloadJson.ts';
import { hasGradingAnomaly, summarizeGradingDiagnostics } from '../domain/gradingObservability.ts';

export function GradingDiagnosticsPanel() {
  const network = useNetworkOperations();
  const { loadAiWaveHistory, loadGradingHistory } = network;
  const [waves, setWaves] = useState(loadAiWaveHistory);
  const [targets, setTargets] = useState(loadGradingHistory);
  const [filter, setFilter] = useState<'recovered' | 'failed' | 'zoom'>('recovered');
  useEffect(() => {
    const refresh = () => { setTargets(loadGradingHistory()); setWaves(loadAiWaveHistory()); };
    const unsubscribe = network.subscribe(refresh);
    refresh();
    return unsubscribe;
  }, [network, loadAiWaveHistory, loadGradingHistory]);
  const summary = useMemo(() => summarizeGradingDiagnostics(targets), [targets]);
  const visible = targets.filter(target => filter === 'failed' ? target.result === 'failed'
    : filter === 'zoom' ? target.calls.some(call => call.rejectedZooms && call.validation === 'valid')
    : target.result === 'validated' && hasGradingAnomaly(target));
  const percentages = (value: number | null) => value === null ? '—' : Math.round(value) + ' %';
  const metrics = [
    ['JSON directement valides', summary.directlyValid],
    ['JSON réparés localement', summary.repaired],
    ['Taux de réparation syntaxique', percentages(summary.syntaxRepairRate)],
    ['Appels LLM évités identifiables', summary.avoided],
    ['Réparations génératives', summary.generativeRepairs],
    ['Relances', summary.relaunches],
    ['Échecs définitifs', summary.finalFailures],
    ['Sous-critères finalement validés', percentages(summary.leafValidationRate)],
  ] as const;

  return <section className="observability-panel observability-review-metrics" aria-label="Diagnostic JSON des corrections">
    <div className="observability-panel-heading"><div>
      <h2>Diagnostic JSON des corrections</h2>
      <p>Dernières corrections suivies dans cet appareil. La validation du barème ne mesure pas l’exactitude scientifique.</p>
    </div></div>
    <div className="observability-review-metric-grid">{metrics.map(([label, value]) =>
      <span key={label}><small>{label}</small><strong>{value}</strong></span>)}</div>
    <p>{summary.validatedLeaves} sous-critère(s) validé(s) sur {summary.finishedLeaves} terminé(s).</p>
    <div className="network-filter-buttons" role="group" aria-label="Filtrer les diagnostics de correction">
      <button type="button" aria-pressed={filter === 'recovered'} onClick={() => setFilter('recovered')}>Récupérés ({summary.recovered})</button>
      <button type="button" aria-pressed={filter === 'zoom'} onClick={() => setFilter('zoom')}>Zooms rejetés, réponse évaluée</button>
      <button type="button" aria-pressed={filter === 'failed'} onClick={() => setFilter('failed')}>Échecs définitifs ({summary.finalFailures})</button>
    </div>
    {waves.length > 0 && <details>
      <summary>Chronologie des vagues IA</summary>
      <AiWaveTimeline waves={waves.filter(wave => wave.correctionId === waves[0]?.correctionId).reverse()} />
      <button type="button" onClick={() => downloadJson({ schemaVersion: 1, waves }, 'companion-vagues-ia.json')}>Exporter les vagues JSON</button>
    </details>}
    {visible.length ? <ul>{visible.slice(-10).reverse().map(entry => <li key={entry.target.targetId}>
      {entry.target.kind === 'subcriterion' ? 'Sous-critère' : entry.target.kind === 'criterion' ? 'Critère' : 'Correction complète'}
      {entry.target.index !== undefined && ' ' + entry.target.index + '/' + entry.target.total}
      {' · ' + entry.attempts + ' tentative(s) · ' + entry.calls.length + ' appel(s) de correction'}
      {entry.failure && ' · ' + gradingFailureLabels[entry.failure]}
      {entry.retryStopped && ' · ' + gradingStopLabels[entry.retryStopped]}
    </li>)}</ul> : <p>Aucun résultat pour ce filtre.</p>}
  </section>;
}
