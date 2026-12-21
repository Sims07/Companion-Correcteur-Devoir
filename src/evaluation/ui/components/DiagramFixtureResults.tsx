import { DiagramDecisionHybridDetails } from './DiagramDecisionHybridDetails.tsx';
import { Button } from '../../../shared/ui/design-system/index.ts';
import { fixturePointerIssueLabels, fixturePointerPairReadings, type buildScientificDiagramFixtureReport } from '../../domain/scientificDiagramFixtures.ts';
import { diagramMethodLabels } from '../../domain/scientificDiagramProtocol.ts';

type FixtureReport = ReturnType<typeof buildScientificDiagramFixtureReport>;

interface Props {
  fixtureReport: FixtureReport;
  busy: boolean;
  fixtureLoading: boolean;
  copyFixtureReport: () => Promise<void>;
  downloadFixtureReport: () => void;
}

export function DiagramFixtureResults({ fixtureReport, busy, fixtureLoading, copyFixtureReport, downloadFixtureReport }: Props) {
  return <section id="evaluation-diagram-fixture-results" className="pilot-evaluation-report" aria-label="Résultats des schémas scientifiques">
    <div className="pilot-evaluation-report-head">
      <div><h4>Comparaison aux notes de référence</h4><p>{busy || fixtureLoading ? 'Rapport partiel : les passages terminés sont déjà exportables. ' : ''}La note reste « Non noté » lorsqu’une revue est requise ou que le parcours mesure uniquement des décisions. System One et logprobs sont mesurés séparément des points attribués.</p></div>
      <div className="pilot-evaluation-report-actions">
        <Button variant="secondary" onClick={() => { void copyFixtureReport(); }}>Copier le rapport pour ChatGPT</Button>
        <Button variant="secondary" onClick={downloadFixtureReport}>Exporter le rapport JSON</Button>
      </div>
    </div>
    <div className="pilot-evaluation-table-scroll">
      <table className="pilot-evaluation-table">
        <thead><tr><th>Schéma</th><th>Configuration</th><th>Parcours</th><th>Attendu</th><th>Notes obtenues</th><th>Exécution</th><th>Décisions récupérées</th><th>Justesse stricte</th><th>Légendes et traits</th><th>Think (demande / trace)</th><th>Stabilité</th><th>Temps moyen</th></tr></thead>
        <tbody>{fixtureReport.cases.flatMap((caseResult) => caseResult.summaries.map((summary) => {
          const experiments = caseResult.experiments.filter((experiment) => experiment.profileId === summary.profileId && experiment.method === summary.method);
          return <tr key={caseResult.caseId + '-' + summary.profileId + '-' + summary.method}>
            <th scope="row">{caseResult.label}</th>
            <td>{summary.profileName}</td>
            <td>{diagramMethodLabels[summary.method]}</td>
            <td>{caseResult.referenceScore}/10</td>
            <td>{experiments.flatMap((experiment) => experiment.graphEvidence ? [<details key={experiment.repetition}>
              <summary>Graphe du passage {experiment.repetition}</summary>
              <pre>{JSON.stringify(experiment.graphEvidence.pages, null, 2)}</pre>
            </details>] : [])}{experiments.map((experiment) => experiment.score === null ? 'Non noté' : experiment.score + '/10').join(' · ')}</td>
            <td>
              {experiments.map((experiment) => {
                if (experiment.logprobRouting?.unavailable) return 'Logprobs indisponibles — mesure non concluante';
                if (experiment.status !== 'success') {
                  return experiment.failureCategory === 'model-unavailable' ? 'Modèle indisponible'
                    : experiment.failureCategory === 'connection' ? 'Connexion échouée'
                    : experiment.failureCategory === 'system-one-unavailable' ? 'System One indisponible'
                    : experiment.failureCategory === 'generation-limit' ? 'Limite de génération atteinte'
                    : experiment.failureCategory === 'invalid-or-incomplete-output' ? 'Réponse JSON invalide ou incomplète'
                    : experiment.failureCategory === 'timeout' ? 'Délai dépassé'
                    : 'Échec de traitement (cause à consulter dans le diagnostic)';
                }
                if (experiment.method === 'direct-image-logprobs') return 'Décisions seules · sans note';
                return experiment.scoreStatus === 'scored' ? 'Notée'
                  : experiment.scoreStatus === 'teacher-review-required' ? 'Arbitrage nécessaire'
                  : 'Réponse non notée';
              }).join(' · ')}
              {experiments.map(experiment => experiment.decisionHybrid && <DiagramDecisionHybridDetails key={'decision-' + experiment.repetition}
                metrics={experiment.decisionHybrid} repetition={experiment.repetition} />)}
              {experiments.filter(experiment => experiment.logprobRouting).map(experiment => <small key={'routing-' + experiment.repetition} className="diagram-protocol-diagnostic">{experiment.logprobRouting!.probes} sonde(s) logprobs{experiment.method !== 'direct-image-logprobs' && !experiment.logprobRouting!.unavailable && ' · ' + experiment.logprobRouting!.fastCriteria + '/' + experiment.logprobRouting!.totalCriteria + ' unités proposées sans génération'}{experiment.execution && ' · ' + experiment.execution.concurrency + ' requête(s) simultanée(s) maximum · ' + (experiment.execution.granularity === 'subcriterion' ? 'par sous-critère' : 'par critère principal')}</small>)}
              {experiments.some((experiment) => experiment.status !== 'success' && experiment.diagnostics.analysisCalls > 0)
                && <small className="diagram-protocol-diagnostic">
                  {experiments.filter((experiment) => experiment.status !== 'success' && experiment.diagnostics.analysisCalls > 0)
                    .map((experiment) => experiment.diagnostics.analysisCalls + ' appel(s) IA, '
                      + experiment.diagnostics.repairCalls + ' réparation(s)'
                      + (experiment.diagnostics.generationLimitHits
                        ? ', ' + experiment.diagnostics.generationLimitHits + ' arrêt(s) sur limite' : '')
                      + (experiment.diagnostics.generationBudgetTokens
                        ? ', plafond ' + experiment.diagnostics.generationBudgetTokens + ' tokens/appel' : '')
                      + (experiment.diagnostics.invalidPoints?.length
                        ? ' · notes rejetées : ' + experiment.diagnostics.invalidPoints
                          .map((point) => point.path + ' = ' + String(point.received) + ' (maximum ' + point.maximum + ')').join('; ')
                        : '')
                    ).join(' · ')}
                </small>}
            </td>
            <td>{summary.resolvedDecisions}/{summary.totalDecisions}</td>
            <td>{summary.accuracyPercent === null ? 'Non mesurable' : summary.accuracyPercent + ' %'}</td>
            <td>{caseResult.labelPointerChallenge
              ? (() => {
                const target = summary.decisions.find((decision) => decision.key === caseResult.labelPointerChallenge?.criterionKey);
                if (!target) return 'Non mesurable';
                const expected = caseResult.labelPointerChallenge.expected === 'correct' ? 'present' : 'absent';
                const correct = target.choices.filter((choice) => choice === expected).length;
                return correct + '/' + target.choices.length + ' détection(s)';
              })() : '—'}</td>
            <td>{experiments.map((experiment) => (
              (experiment.thinkingRequested ? 'ON' : experiment.thinkingRequested === false ? 'OFF' : 'Inconnu')
              + (typeof experiment.thinkingSetting === 'string' ? ' (' + experiment.thinkingSetting + ')' : '')
              + ' / ' + (experiment.thinkingObserved === true ? 'émise' : experiment.thinkingObserved === false ? 'non détectée' : 'non mesurée')
              + (experiment.diagnostics.generatedTokens !== null ? ' · ' + experiment.diagnostics.generatedTokens + ' tokens' : '')
            )).join(' · ')}</td>
            <td>{summary.stableResolvedTargets === null ? 'Non mesurée' : summary.stableResolvedTargets + '/' + summary.totalTargets}</td>
            <td>{summary.meanDurationMs !== null ? (summary.meanDurationMs / 1000).toFixed(1) + ' s (moteur)' : experiments.length > 0 && experiments.every(experiment => experiment.clientDurationMs !== null) ? (experiments.reduce((sum, experiment) => sum + (experiment.clientDurationMs ?? 0), 0) / experiments.length / 1000).toFixed(1) + ' s (application)' : '—'}</td>
          </tr>;
        }))}</tbody>
      </table>
    </div>
    <details className="pilot-evaluation-reference">
      <summary>Diagnostic des erreurs et différenciation D/E (également dans le JSON)</summary>
      <p className="pilot-evaluation-hint">
        D/E ne diffèrent que par les destinations de quatre traits de rappel. Un résultat « non concluant »
        signifie que l'un des deux passages manque ou est incertain. Les justifications courtes sont
        issues du modèle sur les seuls dessins synthétiques, et ne constituent pas une vérification indépendante.
      </p>
      {fixtureReport.pairedDiagnostics.map((pair) => {
        const { D, E } = fixturePointerPairReadings(fixtureReport, pair);
        const pointerDifference = D.points === null || E.points === null ? null : Number((D.points - E.points).toFixed(4));
        return <div key={pair.profileId + pair.model + pair.method + pair.repetition} className="diagram-protocol-decision-list">
        <strong>{pair.profileId} · {pair.model} · {diagramMethodLabels[pair.method as keyof typeof diagramMethodLabels]} · passage {pair.repetition}</strong>
        <p>Accord catégoriel D/E : {pair.status === 'detected' ? 'Exact' : pair.status === 'missed' ? 'Non exact' : 'Non concluant'}
          {' · '}D : {pair.controlChoice} · E : {pair.alteredChoice}
          {pair.graphV2 && <> · V2 relations : {pair.graphV2.status === 'detected' ? '4 inversions reconnues'
            : pair.graphV2.status === 'missed' ? 'aucune différence reconnue'
              : pair.graphV2.status === 'partial' ? 'différence partielle' : 'inconclusif'}
            {' (' + pair.graphV2.observedChangedTargets.length + '/4 changements, D '
              + pair.graphV2.controlMatched + '/6, E ' + pair.graphV2.alteredMatched
              + '/6, indécis ' + pair.graphV2.unresolved + ')'}
          </>}
          {' · '}écart des points des traits de rappel : {pointerDifference === null ? 'non mesuré' : pointerDifference.toLocaleString('fr-FR') + ' pt'}
          {' (attendu : 0,68 pt)'}
          {D.issue ? ' · D : ' + fixturePointerIssueLabels[D.issue] : ''}
          {E.issue ? ' · E : ' + fixturePointerIssueLabels[E.issue] : ''}
          {' · '}écart des notes globales : {pair.proposedScoreDifference === null ? 'non mesuré' : pair.proposedScoreDifference.toLocaleString('fr-FR') + ' pt'}
          {' · '}légendes en colonne : {pair.alignmentDetectedBoth === null ? 'non mesuré'
            : pair.alignmentDetectedBoth ? 'erreur détectée dans D et E' : 'erreur non détectée dans les deux'}
          {' · '}autres critères modifiés : {pair.unexpectedChanges.length ? pair.unexpectedChanges.join(', ') : 'aucun observé'}
          {pair.identicalChoices === true ? ' · Même réponse sur tous les critères : attention au biais tout-présent.' : ''}
        </p>
      </div>; })}
      {!fixtureReport.pairedDiagnostics.length && <p>Aucun couple D/E encore disponible.</p>}
      {fixtureReport.cases.filter((item) => item.diagnostic.length > 0).map((caseResult) =>
        <div key={caseResult.caseId} className="diagram-protocol-decision-list">
          <strong>{caseResult.label}</strong>
          {caseResult.diagnostic.map((diagnostic) => <div key={diagnostic.profileId + diagnostic.method + diagnostic.repetition}>
            <p>{diagnostic.profileId} · passage {diagnostic.repetition}
              {' · '}écart à la référence : {diagnostic.scoreDelta === null ? 'non mesuré' : diagnostic.scoreDelta + ' pt'}
              {' · '}écarts de critères : {diagnostic.mismatchedTargets.length}
              {' · '}non résolus : {diagnostic.unresolvedTargets.length}
              {diagnostic.allPresentPattern ? ' · Toutes les réponses sont « présent »' : ''}
            </p>
            {diagnostic.graphV2 && <details>
              <summary>Graphe V2 · {diagnostic.graphV2.correct}/6 destinations observées conformément au dessin,
                {' '}{diagnostic.graphV2.wrong} erronées, {diagnostic.graphV2.uncertain} incertaines
              </summary>
              <p>Mise en page observée : {diagnostic.graphV2.observedLayout} · couverture déclarée :
                {' '}{diagnostic.graphV2.claimComplete ? 'complète' : 'partielle'}.
                Ces relations sont les déclarations du modèle, pas une validation visuelle indépendante.</p>
              {diagnostic.graphV2.findings.map((item) => <div key={item.phase + item.label}>
                <strong>{item.phase} · {item.label}</strong> : attendu {item.expectedKind} ;
                {' '}observé {item.observedKind ?? 'inconnu'} ({item.state})
              </div>)}
            </details>}
            {diagnostic.mismatchedTargets.map((mismatch) => {
              const observation = caseResult.experiments.find((experiment) =>
                experiment.profileId === diagnostic.profileId && experiment.method === diagnostic.method
                && experiment.repetition === diagnostic.repetition)?.observations.find((item) => item.key === mismatch.key);
              return <div key={mismatch.key}>
                <code>{mismatch.key}</code> · attendu : {mismatch.expected} ({mismatch.referencePoints} pt)
                {' · '}obtenu : {mismatch.received} ({mismatch.awardedPoints ?? 'non noté'} pt)
                {observation?.syntheticEvidenceExcerpt ? ' · Justification du modèle : ' + observation.syntheticEvidenceExcerpt : ''}
              </div>;
            })}
          </div>)}
        </div>)}
    </details>
    <details className="pilot-evaluation-reference">
      <summary>Voir les décisions attendues et obtenues sur chaque dessin</summary>
      {fixtureReport.cases.filter((item) => item.summaries.length).map((caseResult) => <div key={caseResult.caseId}>
        <strong>{caseResult.label} — référence {caseResult.referenceScore}/10</strong>
        {caseResult.summaries.map((summary) => <div key={summary.profileId + '-' + summary.method} className="diagram-protocol-decision-list">
          <strong>{summary.profileName} — {summary.model} · {diagramMethodLabels[summary.method]}</strong>
          {summary.decisions.map((decision) => <div key={decision.key}>
            <code>{decision.key}</code> · référence : {decision.reference ?? 'non renseignée'}
            {' · '}réponses : {decision.choices.join(', ')}
          </div>)}
        </div>)}
      </div>)}
    </details>
    <p className="pilot-evaluation-hint">Une exécution « Réussie » sans note peut contenir des choix utilisables ; inspectez « Décisions récupérées ». Une configuration échouée avant lecture peut être indisponible ou mal paramétrée : l’erreur précise figure dans Observabilité, pas dans cet export sans informations de connexion.</p>
    <p className="pilot-evaluation-hint">{fixtureReport.limitations}</p>
  </section>;
}
