import { standardRevision, type describeExecution } from '../../domain/operationalConfiguration.ts';

const labels = { standard: 'Biologie classique', diagram: 'Schémas scientifiques', mixed: 'Devoir mixte' };
const methodLabels = { generative: 'Générative', decision: 'Décisionnelle', 'visual-decision': 'Décisionnelle sur image',
  'hybrid-choice': 'Hybride décisionnelle', 'hybrid-logprobs': 'Hybride LogProbs' };

export function CorrectionExecutionDetails({ execution }: { execution?: ReturnType<typeof describeExecution> }) {
  if (!execution) return null;
  const { methods, standard, diagram } = execution;
  const sections = methods ? (['standard','diagram','mixed'] as const).flatMap(category => {
    const method = methods[category];
    if (!method) return [];
    return [{ category: labels[category], method, settings: category === 'mixed' ? [standard, diagram]
      : [category === 'standard' ? standard : diagram] }];
  }) : [{ category: 'Historique', method: { revision: execution.revision, profile: execution.profile, label: undefined, fallback: undefined }, settings: [standard, diagram] }];
  return <details className="copy-advanced-options">
    <summary>Méthode utilisée pour cette correction</summary>
    {!!execution.diagramFallbacks?.length && <p>Repli génératif utilisé pour {execution.diagramFallbacks.length} élément(s) du barème graphique.</p>}
    {sections.map(({ category, method, settings }) => <section key={category} aria-label={category}>
      <h4>{category}</h4>
      <p>{methodLabels[method.profile.strategy]} · {method.label ?? (method.revision === standardRevision ? 'Standard' : 'Laboratoire')}</p>
      {method.revision !== standardRevision && <p>Version : {method.revision}</p>}
      {method.fallback && <p>Méthode demandée non exécutée : {method.fallback.reason}</p>}
      {method.profile.fallback === 'generate-on-abstention' && <p>Repli génératif autorisé en cas d’abstention.</p>}
      {settings.map((entry,index) => <ul key={index}>
        <li>Modèle : {entry.analysisModel || 'non renseigné'}{entry.visionModel && entry.visionModel !== entry.analysisModel ? ' · Lecture : ' + entry.visionModel : ''}</li>
        <li>Parallélisme ×{entry.criterionConcurrency ?? 1} · {entry.diagramGranularity ?? 'auto'} · {entry.callScheduling === 'synchronized-waves' ? 'vagues synchronisées' : 'continu'}</li>
        <li>Raisonnement {entry.thinking ? entry.thinkingLevel ?? 'activé' : 'désactivé'} · Zoom {entry.smartZoom ? 'activé' : 'désactivé'} · Contexte partagé {entry.sharedResponsesCorrection ? 'activé' : 'désactivé'}</li>
        <li>Température {entry.analysisTemperature ?? 'par défaut'} · Top-p {entry.analysisTopP ?? 'par défaut'} · Top-k {entry.analysisTopK ?? 'par défaut'} · Contexte {entry.contextLength ?? 'par défaut'}</li>
      </ul>)}
    </section>)}
  </details>;
}
