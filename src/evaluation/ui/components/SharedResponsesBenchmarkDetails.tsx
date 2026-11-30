import type { DiagramConcurrencySample } from '../../application/diagramConcurrencyBenchmark.ts';

const roundLabels = {
  parent: 'Contexte mère', decision: 'Décision rapide', generation: 'Correction générative',
  inspection: 'Inspection', repair: 'Réparation', readiness: 'Disponibilité',
};

const familyLabels: Record<string, string> = {
  drawing: 'Présentation du dessin', proportions: 'Proportions', title: 'Titre', legends: 'Légendes',
  leaders: 'Traits de rappel et structures associées', structures: 'Structures biologiques', understanding: 'Compréhension scientifique',
};

const benefitLabels = {
  beneficial: 'Bénéfique', neutral: 'Neutre', degrading: 'Dégradante',
  unresolved: 'Non résolue', unmeasurable: 'Non mesurable',
};

export function SharedResponsesBenchmarkDetails({ sample }: { sample: DiagramConcurrencySample }) {
  const experiment = sample.prefixExperiment;
  if (!experiment?.leaves || !experiment.responses || !experiment.execution) return null;
  const { leaves, execution, responses } = experiment;
  const seconds = (ms: number) => (ms / 1000).toFixed(2) + ' s';
  const percentage = responses.cacheRatio === undefined ? 'Indisponible' : (100 * responses.cacheRatio).toFixed(1) + ' %';
  const timeline = [...experiment.responsesRounds].sort((a, b) => (a.offsetMs ?? 0) - (b.offsetMs ?? 0));
  return <details>
    <summary>Diagnostic du schéma {sample.caseId} · {execution.effectiveMethod === 'hybrid-choice' ? 'Hybride' : 'Génératif'} · {execution.zoomEnabled ? 'avec zoom' : 'zoom désactivé'}</summary>
    <p>Temps réel {seconds(sample.durationMs)} · Appels cumulés {seconds(responses.cumulativeMs)} · Cache déclaré {percentage} · Jetons générés {responses.generatedTokens ?? 'Indisponible'}</p>
    <p>{responses.crops} recadrage(s) envoyé(s) · {leaves.filter(leaf => leaf.zoom.requested).length} sous-critère(s) avec demande d’inspection · {leaves.filter(leaf => leaf.decision?.correct === false).length} décision(s) rapide(s) en écart avec le barème</p>
    <table>
      <thead><tr><th>Sous-critère</th><th>Points / référence</th><th>Décision rapide</th><th>Inspection</th><th>Attente et effet</th></tr></thead>
      <tbody>{leaves.map(leaf => <tr key={leaf.targetIndex}>
        <td>{leaf.subcriterionId ?? leaf.criterionId}</td>
        <td>{leaf.points ?? '—'} / {leaf.reference ?? '—'}</td>
        <td>{leaf.decision ? [leaf.decision.letter, leaf.decision.accepted ? 'acceptée' : leaf.decision.fallback ? 'repli génératif' : '—'].filter(Boolean).join(' · ') : '—'}</td>
        <td>{leaf.zoom.invalid ? 'Demande invalide ou non résolue · ' : ''}{leaf.zoom.transmitted ? leaf.zoom.transmitted + ' recadrage(s) envoyé(s)' : leaf.zoom.requested ? 'Demandée' : leaf.zoom.enabled ? 'Aucune demande' : '—'}</td>
        <td>{leaf.zoom.waitMs === null ? '—' : seconds(leaf.zoom.waitMs)}{leaf.zoom.benefit && ' · ' + benefitLabels[leaf.zoom.benefit]}
          {leaf.zoom.comparison && ' · ' + leaf.zoom.comparison.before.points + ' → ' + leaf.zoom.comparison.after.points}</td>
      </tr>)}</tbody>
    </table>
    {experiment.hybrid?.byFamily && <details>
      <summary>Décisions par famille de sous-critères</summary>
      <table>
        <thead><tr><th>Famille</th><th>Acceptées</th><th>Exactes</th><th>En écart</th><th>Indéterminées</th><th>Replis</th></tr></thead>
        <tbody>{Object.entries(experiment.hybrid.byFamily).map(([family, row]) => <tr key={family}>
          <td>{familyLabels[family] ?? family}</td><td>{row.accepted}</td><td>{row.exact}</td>
          <td>{row.errors}</td><td>{row.indeterminate}</td><td>{row.fallbacks}</td>
        </tr>)}</tbody>
      </table>
    </details>}
    <details>
      <summary>Chronologie des requêtes</summary>
      <table>
        <thead><tr><th>Appel</th><th>Début</th><th>Durée</th><th>Temps écoulé dans la campagne</th></tr></thead>
        <tbody>{timeline.map((round, index) => {
          const label = round.role === 'parent' || round.role === 'readiness' ? round.role
            : round.kind === 'repair' ? 'repair' : round.role === 'continuation' ? 'inspection' : round.kind ?? 'generation';
          return <tr key={index}>
            <td>{roundLabels[label]}{round.targetIndex ? ' · ' + round.targetIndex : ''}{(round.attempt ?? 1) > 1 ? ' · tentative ' + round.attempt : ''}{round.error ? ' · ' + round.error : ''}</td>
            <td>{round.offsetMs === undefined ? '—' : seconds(round.offsetMs)}</td><td>{seconds(round.elapsedMs)}</td>
            <td>{round.offsetMs !== undefined && <div style={{ position: 'relative', minWidth: '10rem', height: '1em' }}>
              <span aria-hidden="true" style={{ position: 'absolute', left: (round.offsetMs / sample.durationMs * 100) + '%',
                width: (round.elapsedMs / sample.durationMs * 100) + '%', height: '100%', background: 'currentColor' }} />
            </div>}</td>
          </tr>;
        })}</tbody>
      </table>
    </details>
  </details>;
}
