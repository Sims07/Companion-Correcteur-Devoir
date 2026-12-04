import { gradingFailureLabels } from '../../../shared/domain/gradingDiagnostics.ts';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../../../shared/ui/design-system/index.ts';
import { downloadJson } from '../../../shared/ui/downloadJson.ts';
import type { AiModelProfile } from '../../../shared/domain/aiModelProfiles.ts';
import type { CorrectionWorkspaceService, ScientificDiagramAnalysisService } from '../../../correction/api/index.ts';
import { runExperimentalCorrection, type ExperimentalCampaign } from '../../application/experimentalCorrection.ts';
import { validationTargets } from '../../domain/experimentalValidation.ts';
import { SCIENTIFIC_DIAGRAM_FIXTURES, SCIENTIFIC_DIAGRAM_FIXTURE_CONTEXT, SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC } from '../../domain/scientificDiagramFixtures.ts';
import { diagramTargetKey } from '../../domain/scientificDiagramProtocol.ts';
import { planSavedDiagramEvaluation, savedDiagramMethodLabels } from '../../domain/savedDiagramEvaluation.ts';
import type { ExperimentalLabRepository } from '../../ports/experimentalLabRepository.ts';
import { prepareBundledDiagramFile } from './ScientificDiagramProtocolPanel.tsx';

type Progress = { phase: string; current: number; total: number };

export function useSavedDiagramEvaluation(service: CorrectionWorkspaceService,
  classifier: ScientificDiagramAnalysisService, repository: ExperimentalLabRepository | undefined) {
  const active = useRef<AbortController | null>(null);
  const started = useRef(0);
  const [progress, setProgress] = useState<Progress>();
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [campaign, setCampaign] = useState<ExperimentalCampaign>();
  const [cancellable, setCancellable] = useState(false);
  const [runningProfile, setRunningProfile] = useState('');

  const running = Boolean(progress);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setElapsed(performance.now() - started.current), 250);
    return () => window.clearInterval(timer);
  }, [running]);

  useEffect(() => () => active.current?.abort(), []);

  function stop() {
    active.current?.abort();
    setCancellable(false);
    setProgress(previous => previous && { ...previous, phase: 'Interruption en cours' });
  }

  async function start(profile: AiModelProfile) {
    if (active.current || !repository) return;
    const saved = structuredClone(profile);
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    setError(''); setNotice(''); setRunningProfile(saved.name);
    started.current = performance.now(); setElapsed(0); setCancellable(true);
    const total = SCIENTIFIC_DIAGRAM_FIXTURES.length;
    setProgress({ phase: 'Préparation des dessins intégrés', current: 0, total });
    try {
      const problem = planSavedDiagramEvaluation(saved).issue;
      if (problem) throw new Error(problem);
      const rubric = SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC;
      const targets = validationTargets(rubric);
      const copies = [];
      for (const fixture of SCIENTIFIC_DIAGRAM_FIXTURES) {
        const file = await prepareBundledDiagramFile(fixture.id);
        signal.throwIfAborted();
        const images = await service.prepareFiles([file]);
        signal.throwIfAborted();
        if (!images.length) throw new Error('Dessin ' + fixture.id + ' indisponible.');
        copies.push({ id: fixture.id, images,
          reference: targets.map(target => target.subcriterionId ? fixture.referencePoints[diagramTargetKey(target.criterionId, target.subcriterionId)] ?? null : null) });
      }
      const result = await runExperimentalCorrection({
        category: 'diagram', rubric, question: SCIENTIFIC_DIAGRAM_FIXTURE_CONTEXT, copies,
        subjectImages: [], configuration: saved.configuration, savedDiagramProfile: saved, repetitions: 1,
        classroomCorpus: false, runtime: '', quantization: '',
      }, service, classifier, signal, next => { if (!signal.aborted) setProgress(next); });
      signal.throwIfAborted();
      setCampaign(result); setCancellable(false);
      setProgress({ phase: 'Enregistrement du rapport', current: total, total });
      await repository.saveCampaign(result);
      setNotice(result.trials.some(trial => trial.error || trial.scores.some(score => score === null))
        ? 'Batterie terminée avec des résultats incomplets. Les passages réalisés ont été enregistrés.'
        : 'Batterie terminée et enregistrée.');
    } catch (cause) {
      if (signal.aborted) setNotice('Batterie interrompue. Le dernier rapport terminé est conservé.');
      else setError(cause instanceof Error ? cause.message : 'La batterie a échoué.');
    } finally {
      active.current = null; setProgress(undefined); setCancellable(false);
    }
  }

  return { start, stop, running, runningProfile, progress, elapsed, campaign, error, notice, cancellable };
}

export function SavedDiagramEvaluationReport({ task }: { task: ReturnType<typeof useSavedDiagramEvaluation> }) {
  const { campaign, progress, error, notice } = task;
  if (!campaign && !progress && !error && !notice) return null;
  const incomplete = campaign?.trials.some(trial => trial.error || trial.scores.some(score => score === null));
  const number = (value: number) => value.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
  const percent = (value: number) => number(100 * value) + ' %';
  return <section className="panel" aria-labelledby="radar-saved-configuration-title">
    <h3 id="radar-saved-configuration-title">Batterie de la configuration enregistrée</h3>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {progress && <>
      <p role="status">{task.runningProfile} · {progress.phase} · {progress.current}/{progress.total} · {Math.floor(task.elapsed / 1000)} s</p>
      <Button variant="secondary" disabled={!task.cancellable} onClick={task.stop}>Arrêter la batterie</Button>
    </>}
    {campaign && <>
      <p>{campaign.savedDiagramProfile?.name} · {campaign.applied.analysisModel} · {savedDiagramMethodLabels[campaign.profile.strategy]}
        {' · '}{campaign.applied.transport} · Zoom {campaign.applied.smartZoom ? 'activé' : 'désactivé'}
        {' · Contexte mère '}{campaign.applied.sharedResponsesCorrection ? 'activé' : 'désactivé'}.
        {' Parallélisme : '}{campaign.requested.criterionConcurrency === 'auto' ? 'Auto, résolu à ' : ''}×{campaign.applied.criterionConcurrency}.</p>
      <p>Les notes de référence de ces dessins synthétiques sont provisoires. Cette batterie ne valide pas à elle seule une méthode pour des copies réelles.</p>
      {incomplete && <p>Comparaison non concluante : certaines notes manquent. Elles ne sont pas remplacées par des zéros.</p>}
      {campaign.assessment && <p>Barème évalué : {percent(campaign.assessment.metrics.completeness)}
        {!incomplete && <> · Accord exact : {percent(campaign.assessment.metrics.exactness)}
          {' · Écart absolu : '}{percent(campaign.assessment.metrics.meanError)}</>}.</p>}
      <div className="radar-method-audit-scroll"><table>
        <caption>Résultats par dessin</caption>
        <thead><tr><th>Dessin</th><th>Note /10</th><th>Référence /10</th><th>Faux positifs du raccourci décisionnel</th><th>Temps</th><th>Pic de parallélisme</th><th>Contexte mère observé</th><th>Tokens en cache déclarés</th><th>Requêtes avec recadrage</th></tr></thead>
        <tbody>{campaign.trials.map(trial => {
          const cached = trial.responses.flatMap(round => round.cachedPromptTokens === undefined ? [] : [round.cachedPromptTokens]);
          const fast = campaign.targets.flatMap((target, index) => {
            const criterion = trial.proposal?.criteria.find(item => item.criterionId === target.criterionId);
            const leaf = criterion?.subcriteria?.find(item => item.subcriterionId === target.subcriterionId);
            return leaf?.decisionSource === 'visual-choice'
              ? [leaf.points > campaign.references[trial.copy]![index]! + .00001] : [];
          });
          return <tr key={trial.copy}>
            <th scope="row">{trial.copy}</th><td>{!trial.proposal || trial.scores.some(score => score === null) ? 'Incomplète' : number(trial.proposal.finalScore)}
              {trial.finalFailures?.map(stage => <p key={stage}>{gradingFailureLabels[stage]}</p>)}</td>
            <td>{number(campaign.references[trial.copy]!.reduce((sum, score) => sum + score, 0))}</td>
            <td>{fast.length ? fast.filter(Boolean).length + ' / ' + fast.length : 'Aucun raccourci'}</td>
            <td>{number(trial.elapsedMs / 1000)} s</td><td>{trial.peakWorkers ? '×' + trial.peakWorkers : 'Non mesuré'}</td>
            <td>{trial.responses.some(round => round.role === 'child' && !round.error && round.status !== undefined && round.status < 400) ? 'Oui' : 'Non observé'}</td>
            <td>{cached.length ? number(cached.reduce((sum, count) => sum + count, 0)) : 'Non déclaré'}</td>
            <td>{number(trial.responses.filter(round => round.crops > 0).length)}</td>
          </tr>;
        })}</tbody>
      </table></div>
      <Button variant="secondary" onClick={() => downloadJson({
        ...campaign, trials: campaign.trials.map(({ diagnostics: _diagnostics, errorMessage: _error, ...trial }) => ({
          ...trial, responses: trial.responses.map(({ error: roundError, ...round }) => ({ ...round, failed: Boolean(roundError) })),
        })),
      }, 'companion-batterie-configuration-' + campaign.id + '.json')}>Exporter la batterie JSON</Button>
    </>}
  </section>;
}
