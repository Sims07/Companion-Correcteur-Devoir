import { biologyPoints, campaignGroups } from '../../evaluation/domain/radarTimeline.ts';
import { countedUsableBiologyGrades } from '../../evaluation/domain/evaluationIssueReport.ts';
import { awaitOrAbort } from '../../shared/domain/awaitOrAbort.ts';
import { useEffect, useState } from 'react';
import type { CorrectionWorkspaceService } from '../../correction/application/correctionWorkspaceService.ts';
import { parseGradingProposal } from '../../correction/domain/grading.ts';
import type { ModelEvaluationConfiguration } from '../../evaluation/domain/modelEvaluation.ts';
import type { DiagnosticModelResult } from '../../correction/ports/aiProvider.ts';
import type { AiModelProfile } from '../../shared/domain/aiModelProfiles.ts';
import { buildAssignmentContext } from '../../correction/domain/assignmentContext.ts';
import { PILOT_CASES, PILOT_QUESTION, PILOT_RUBRIC, PILOT_TITLE, buildPilotReport, isLocalPilotProfile, supportsPilotConcurrency, pilotSelectionIssue, selectPilotProfiles, type PilotCase, type PilotRun } from '../../evaluation/domain/pilotEvaluationProtocol.ts';
import { biologyRadarObservations, loadBiologyRadarHistory, mergeBiologyRadarHistory, saveBiologyRadarHistory } from '../../evaluation/domain/biologyTeacherRadar.ts';
import { ALL_QUESTION_CONTRACT_CASES, QUESTION_CONTRACT_CASES, buildQuestionContractReport, type QuestionContractRun, type QuestionContractVariant } from '../../evaluation/domain/questionContractPilot.ts';
import { buildQuestionContractRepeatabilityReport, questionContractRepeatabilitySteps, type QuestionContractRepeatabilityRun, type RepeatabilityCount, type RepeatabilitySuite } from '../../evaluation/domain/questionContractRepeatability.ts';
import { runPilotCriterionConcurrency, type PilotConcurrencyRun } from '../../evaluation/application/pilotCriterionConcurrency.ts';
import type { LaboratoryProtocol, PilotRunOptions } from './laboratoryProtocol.ts';

interface BiologyProtocols extends LaboratoryProtocol {
  service: Pick<CorrectionWorkspaceService, 'prepareFiles' | 'checkReady' | 'createProvider'>;
  setEvaluationStageMode: (stage: PilotRunOptions['stage']) => void;
  setEvaluationVisualDirect: (direct: boolean) => void;
  setEvaluationBiologyScenario: (scenario: 'contracts' | 'repeatability' | 'copies') => void;
  setError: (message: string) => void;
}

export function useBiologyProtocols({
  busy, aiModelProfiles, selectedEvaluationProfileIds, releasePilotModels, startModelEvaluation,
  evaluationAbortController, evaluationCancelledRef, pilotMemoryErrorRef, reports,
  service, setEvaluationStageMode, setEvaluationVisualDirect, setEvaluationBiologyScenario, setError,
}: BiologyProtocols) {
  const {
    pilotBusy, setPilotBusy, pilotUploadingCase, setPilotUploadingCase, pilotStopRef,
    pilotImages, setPilotImages, setPilotMessage, setPilotCurrentCase,
  } = reports;
  const [pilotEnabled, setPilotEnabled] = useState(false);
  const [pilotRuns, setPilotRuns] = useState<PilotRun[]>([]);
  const [pilotContractRuns, setPilotContractRuns] = useState<QuestionContractRun[]>([]);
  const [pilotRepeatabilityRuns, setPilotRepeatabilityRuns] = useState<QuestionContractRepeatabilityRun[]>([]);
  const [pilotRepeatabilityPlanned, setPilotRepeatabilityPlanned] = useState<RepeatabilityCount>(3);
  const [pilotRepeatabilitySuite, setPilotRepeatabilitySuite] = useState<RepeatabilitySuite>('baseline');
  const [pilotRepeatabilityProgress, setPilotRepeatabilityProgress] = useState<{ completed: number; total: number } | null>(null);
  const [pilotConcurrencyRuns, setPilotConcurrencyRuns] = useState<PilotConcurrencyRun[]>([]);
  const [biologyRadarHistory, setBiologyRadarHistory] = useState(loadBiologyRadarHistory);
  useEffect(() => {
    const campaignByDate = new Map([...pilotRuns, ...pilotContractRuns, ...pilotRepeatabilityRuns].map(({ record }) => [record.completedAt, record.campaignId]));
    const observations = biologyRadarObservations(pilotRuns, pilotContractRuns, pilotRepeatabilityRuns,
      pilotRepeatabilityPlanned, pilotRepeatabilitySuite);
    if (!observations.length) return;
    setBiologyRadarHistory((existing) => {
      const ids = new Set(existing.map((observation) => observation.id));
      const additions = observations.filter((observation) => !ids.has(observation.id)).map(o => ({ ...o, campaignId: campaignByDate.get(o.recordedAt) }));
      if (!additions.length) return existing;
      const merged = mergeBiologyRadarHistory(existing, additions);
      for (const group of campaignGroups(additions, row => row.campaignId ?? row.id)) {
        const first = group[0]!;
        const rows = merged.filter(row => first.campaignId ? row.campaignId === first.campaignId : row.id === first.id);
        for (const point of biologyPoints(rows)) {
          const owner = group.find(row => row.recordedAt === point.date && row.model === point.model &&
            point.id === [row.campaignId ?? row.id, row.protocol, [row.provider, row.method, row.model].join('::')].join('|'));
          if (owner) Object.assign(owner, { timeline: point });
        }
      }
      return merged;
    });
  }, [pilotRuns, pilotContractRuns, pilotRepeatabilityRuns, pilotRepeatabilityPlanned, pilotRepeatabilitySuite]);
  useEffect(() => {
    if (!saveBiologyRadarHistory(biologyRadarHistory)) setError('Historique biologique non sauvegardé. Exportez les résultats du radar avant de quitter.');
  }, [biologyRadarHistory, setError]);

  function preparePilotProtocol() {
    if (busy || pilotBusy) return;
    setPilotEnabled(true);
    setPilotRuns([]);
    setPilotContractRuns([]);
    setPilotRepeatabilityRuns([]);
    setPilotRepeatabilityProgress(null);
    setPilotConcurrencyRuns([]);
    setPilotImages({});
    setPilotMessage('Prêt : barème isolé et trois textes de référence. Utilisez les configurations sélectionnées dans « Configurations à exécuter » ci-dessous, ou sélectionnez-en de nouvelles.');
    setPilotCurrentCase(null);
    setEvaluationStageMode('analysis');
    setEvaluationVisualDirect(false);
  }

  async function uploadPilotImages(caseId: PilotCase['id'], files: FileList | null) {
    if (!files?.length || pilotBusy || busy) return;
    setPilotUploadingCase(caseId);
    try {
      const prepared = await service.prepareFiles(files);
      setPilotImages((current) => ({ ...current, [caseId]: prepared }));
      setPilotMessage('Photos de la copie ' + caseId + ' prêtes pour l’évaluation.');
    } catch (cause) {
      setPilotMessage('Échec de lecture de la copie ' + caseId + ' : ' + (cause instanceof Error ? cause.message : String(cause)));
    } finally { setPilotUploadingCase(null); }
  }

  async function runPilotProtocol(stage: 'vision' | 'analysis' | 'integrated') {
    if (!pilotEnabled || pilotBusy || busy || pilotUploadingCase) return;
    const profiles = selectPilotProfiles(aiModelProfiles, selectedEvaluationProfileIds);
    const selectionIssue = pilotSelectionIssue(profiles, stage);
    if (selectionIssue) { setPilotMessage(selectionIssue); return; }
    if (profiles.some(isLocalPilotProfile) && !releasePilotModels) { setPilotMessage('Gestionnaire de mémoire Ollama indisponible : protocole bloqué pour éviter de saturer la RAM.'); return; }
    if (stage !== 'analysis' && PILOT_CASES.some((testCase) => !pilotImages[testCase.id]?.length)) {
      setPilotMessage('Ajoutez les photos des copies A, B et C avant de lancer le test Vision.');
      return;
    }
    pilotStopRef.current = false;
    evaluationAbortController.current = new AbortController();
    pilotMemoryErrorRef.current = null;
    setPilotBusy(true);
    setEvaluationStageMode(stage);
    setPilotRuns((current) => current.filter((run) => run.record.stage !== stage));
    try {
      for (const testCase of PILOT_CASES) {
        if (pilotStopRef.current) break;
        setPilotCurrentCase(testCase.id);
        setPilotMessage('Évaluation séquentielle de la copie ' + testCase.id + ' sur ' + profiles.length + ' profil(s).');
        const record = await startModelEvaluation({
          pilotCase: testCase, stage, profiles,
          caseImages: stage === 'analysis' ? [] : pilotImages[testCase.id] ?? [],
        });
        if (record) setPilotRuns((current) => [...current, { caseId: testCase.id, record }]);
        if (evaluationCancelledRef.current) break;
      }
      setPilotMessage(pilotMemoryErrorRef.current ??
        (pilotStopRef.current || evaluationCancelledRef.current
          ? 'Protocole interrompu : les essais terminés restent exportables.'
          : 'Campagne terminée. Les modèles du protocole ont été libérés de la mémoire Ollama. Exportez le rapport complet.'));
    } catch (cause) {
      setPilotMessage('Erreur du protocole : ' + (cause instanceof Error ? cause.message : String(cause)) + '. Les essais terminés restent exportables.');
    } finally {
      setPilotBusy(false);
      setPilotCurrentCase(null);
    }
  }

  async function runPilotQuestionContractBenchmark(profilesOverride?: AiModelProfile[], onlyVariant?: QuestionContractVariant) {
    if (pilotBusy || busy || pilotUploadingCase) return;
    const profiles = profilesOverride ?? selectPilotProfiles(aiModelProfiles, selectedEvaluationProfileIds);
    const issue = pilotSelectionIssue(profiles, 'analysis');
    if (issue) { setPilotMessage(issue); return; }
    if (profiles.some(isLocalPilotProfile) && !releasePilotModels) { setPilotMessage('Gestionnaire de mémoire Ollama indisponible : comparaison bloquée pour protéger la RAM.'); return; }
    pilotStopRef.current = false;
    evaluationAbortController.current = new AbortController();
    evaluationCancelledRef.current = false;
    pilotMemoryErrorRef.current = null;
    setPilotContractRuns([]);
    setEvaluationBiologyScenario('contracts');
    const variants: readonly QuestionContractVariant[] = onlyVariant ? [onlyVariant] : ['standard', 'contract'];
    const planned = QUESTION_CONTRACT_CASES.length * variants.length * profiles.length;
    let usable = 0;
    setPilotBusy(true);
    setEvaluationStageMode('analysis');
    setEvaluationVisualDirect(false);
    try {
      for (const testCase of QUESTION_CONTRACT_CASES) {
        for (const variant of variants) {
          if (pilotStopRef.current || evaluationCancelledRef.current) break;
          setPilotCurrentCase(testCase.id);
          setPilotMessage('Contrats par question · copie ' + testCase.id + ' · ' +
            (variant === 'contract' ? 'variante B enrichie' : 'barème standard') +
            ' · ' + profiles.length + ' configuration(s).');
          const record = await startModelEvaluation({
            pilotCase: testCase, stage: 'analysis', profiles, caseImages: [], contractVariant: variant,
          });
          if (record) {
            setPilotContractRuns((current) => [...current, { caseId: testCase.id, variant, record }]);
            usable += countedUsableBiologyGrades(record.results);
          }
          if (pilotStopRef.current || evaluationCancelledRef.current) break;
        }
        if (pilotStopRef.current || evaluationCancelledRef.current) break;
      }
      const complete = !pilotStopRef.current && !evaluationCancelledRef.current &&
        usable === planned;
      setPilotMessage(pilotMemoryErrorRef.current ??
        (pilotStopRef.current || evaluationCancelledRef.current
          ? 'Comparaison interrompue : les résultats terminés restent exportables.'
          : complete ? 'Comparaison standard / variante B terminée. Copiez le rapport JSON pour analyser les écarts.'
            : 'Comparaison partielle : des notes ou sous-critères restent indéterminés.'));
      return { usable, planned };
    } catch (cause) {
      setPilotMessage('Erreur de comparaison : ' + (cause instanceof Error ? cause.message : String(cause)) +
        '. Les essais terminés restent exportables.');
    } finally {
      setPilotBusy(false);
      setPilotCurrentCase(null);
    }
  }

  async function runPilotRepeatabilityBenchmark(repetitions: RepeatabilityCount, suite: RepeatabilitySuite = 'baseline', profilesOverride?: AiModelProfile[], variant: QuestionContractVariant = 'contract') {
    if (pilotBusy || busy || pilotUploadingCase || (repetitions !== 3 && repetitions !== 5)) return;
    const profiles = profilesOverride ?? selectPilotProfiles(aiModelProfiles, selectedEvaluationProfileIds);
    const issue = pilotSelectionIssue(profiles, 'analysis');
    if (issue) { setPilotMessage(issue); return; }
    if (profiles.some(isLocalPilotProfile) && !releasePilotModels) { setPilotMessage('Gestionnaire de mémoire Ollama indisponible : répétabilité bloquée pour protéger la RAM.'); return; }
    const steps = questionContractRepeatabilitySteps(repetitions, suite);
    // Snapshot the selected profiles once: edits to saved settings cannot change a running campaign.
    pilotStopRef.current = false;
    evaluationAbortController.current = new AbortController();
    evaluationCancelledRef.current = false;
    pilotMemoryErrorRef.current = null;
    setPilotRepeatabilityRuns([]);
    setEvaluationBiologyScenario('repeatability');
    const planned = steps.length * profiles.length;
    let usable = 0;
    setPilotRepeatabilityPlanned(repetitions);
    setPilotRepeatabilitySuite(suite);
    setPilotRepeatabilityProgress({ completed: 0, total: steps.length });
    setPilotBusy(true);
    setEvaluationStageMode('analysis');
    setEvaluationVisualDirect(false);
    try {
      for (const [index, step] of steps.entries()) {
        if (pilotStopRef.current || evaluationCancelledRef.current) break;
        const testCase = ALL_QUESTION_CONTRACT_CASES.find((item) => item.id === step.caseId)!;
        setPilotCurrentCase(step.caseId);
        setPilotMessage('Répétabilité ' + (suite === 'paired' ? 'paires A/H/I' : suite === 'stress' ? 'robustesse' : 'variante B') + ' · passage ' + step.repetition + '/' + repetitions +
          ' · copie ' + step.caseId + ' · ' + profiles.length + ' profil(s) · série ' +
          (index + 1) + '/' + steps.length + '.');
        const record = await startModelEvaluation({
          pilotCase: testCase, stage: 'analysis', profiles, caseImages: [], contractVariant: variant,
        });
        if (record) {
          setPilotRepeatabilityRuns((current) => [...current, { repetition: step.repetition, caseId: step.caseId, variant, record }]);
          usable += countedUsableBiologyGrades(record.results);
          setPilotRepeatabilityProgress({ completed: index + 1, total: steps.length });
        }
        if (pilotStopRef.current || evaluationCancelledRef.current) break;
      }
      const complete = !pilotStopRef.current && !evaluationCancelledRef.current &&
        usable === planned;
      setPilotMessage(pilotMemoryErrorRef.current ??
        (pilotStopRef.current || evaluationCancelledRef.current
          ? 'Répétabilité interrompue : les passages terminés restent exportables, sans être présentés comme répétables.'
          : complete ? 'Répétabilité terminée. Comparez les décisions et exportez le rapport JSON pour ChatGPT.'
            : 'Répétabilité partielle : des notes ou sous-critères restent indéterminés.'));
      return { usable, planned };
    } catch (cause) {
      setPilotMessage('Erreur de répétabilité : ' + (cause instanceof Error ? cause.message : String(cause)) +
        '. Les passages terminés restent exportables.');
    } finally {
      setPilotBusy(false);
      setPilotCurrentCase(null);
    }
  }

  async function runPilotConcurrencyBenchmark(caseId: PilotCase['id']) {
    if (!pilotEnabled || pilotBusy || busy || pilotUploadingCase) return;
    const profiles = selectPilotProfiles(aiModelProfiles, selectedEvaluationProfileIds);
    const issue = pilotSelectionIssue(profiles, 'analysis');
    if (issue) { setPilotMessage(issue); return; }
    const nonLocal = profiles.filter((profile) => !supportsPilotConcurrency(profile));
    if (nonLocal.length) {
      setPilotMessage('Le benchmark CPU / parallélisme ne prend en charge que les serveurs sur cette machine : ' +
        nonLocal.map((profile) => profile.name).join(', ') + '.');
      return;
    }
    if (profiles.some(isLocalPilotProfile) && !releasePilotModels) { setPilotMessage('Gestionnaire de mémoire Ollama indisponible : benchmark bloqué pour protéger la RAM.'); return; }
    const testCase = PILOT_CASES.find((item) => item.id === caseId);
    if (!testCase) return;
    pilotStopRef.current = false;
    evaluationAbortController.current = new AbortController();
    pilotMemoryErrorRef.current = null;
    setPilotBusy(true);
    setPilotCurrentCase(caseId);
    setPilotConcurrencyRuns([]);
    try {
      for (const profile of profiles) {
        if (pilotStopRef.current) break;
        const config = profile.configuration;
        const configuration: ModelEvaluationConfiguration = {
          id: profile.id, name: profile.name, endpoint: config.endpoint,
          apiCompatible: config.apiCompatible, visionModel: config.visionModel, analysisModel: config.analysisModel,
          thinking: config.analysisThinking, criterionByCriterion: true,
          correctionMethod: config.correctionMethod,
        };
        try {
          await awaitOrAbort(() => service.checkReady({
            endpoint: config.endpoint, apiCompatible: config.apiCompatible, apiKey: config.apiKey, model: config.analysisModel,
          }, evaluationAbortController.current?.signal), evaluationAbortController.current!.signal);
          setPilotMessage('Préchauffage local de « ' + profile.name + ' » (non chronométré)…');
          const samples = await runPilotCriterionConcurrency({
            testCase, warmup: true,
            isStopped: () => pilotStopRef.current || evaluationAbortController.current?.signal.aborted === true,
            onProgress: (level, done, total) => setPilotMessage(
              profile.name + ' · ' + level + ' requête(s) simultanée(s) · ' + done + '/' + total + ' critère(s) terminés.'),
            executeCriterion: async (criterion) => {
              // Fresh provider instance per concurrent request: no shared mutable
              // generation state, and the standard teacher pipeline is unchanged.
              const provider = service.createProvider({
                endpoint: config.endpoint, apiCompatible: config.apiCompatible, apiKey: config.apiKey,
                thinkingLevel: config.analysisReasoningEffort, omitReasoningParameter: config.omitReasoningParameter,
                visionModel: config.visionModel, analysisModel: config.analysisModel,
                thinking: config.analysisThinking, criterionByCriterion: true,
                correctionMethod: config.correctionMethod, diagnosticStrategy: 'single',
              });
              const criterionRubric = { title: PILOT_RUBRIC.title, criteria: [criterion] };
              const diagnosticRuns: DiagnosticModelResult[] = [];
              const started = performance.now();
              const raw = await awaitOrAbort(() => provider.generate({
                question: buildAssignmentContext({
                  title: PILOT_TITLE, description: '', educationLevel: 'Université', question: PILOT_QUESTION,
                }),
                rubric: JSON.stringify(criterionRubric, null, 2),
                transcription: testCase.transcription,
                images: [],
              }, undefined, undefined, undefined, (trace) => diagnosticRuns.push(trace), undefined, undefined, undefined, evaluationAbortController.current?.signal), evaluationAbortController.current!.signal);
              const elapsedMs = performance.now() - started;
              const proposal = parseGradingProposal(raw, criterionRubric,
                config.correctionMethod === 'generative' ? testCase.transcription : undefined);
              // Ignore synthetic aggregate traces when real per-request traces
              // exist: otherwise a sequential native/chat call counts twice.
              const calls = diagnosticRuns.filter((trace) => trace.stage === 'analysis' && !trace.requestCount);
              const sum = (key: 'generatedTokens' | 'totalTokens' | 'loadMs'): number | null =>
                calls.length > 0 && calls.every((trace) => typeof trace[key] === 'number')
                  ? calls.reduce((total, trace) => total + (trace[key] ?? 0), 0) : null;
              return {
                proposal: proposal.criteria[0]!,
                elapsedMs,
                generatedTokens: sum('generatedTokens'),
                totalTokens: sum('totalTokens'),
                loadMs: sum('loadMs'),
              };
            },
          });
          setPilotConcurrencyRuns((current) => [...current, {
            caseId, profileId: profile.id, profileName: profile.name,
            analysisModel: config.analysisModel,
            method: config.correctionMethod === 'decision' ? 'decision' : 'generative',
            completedAt: new Date().toISOString(),
            samples,
          }]);
        } catch (cause) {
          setPilotMessage('Essai « ' + profile.name + ' » interrompu : ' +
            (cause instanceof Error ? cause.message : String(cause)));
          pilotStopRef.current = true;
        } finally {
          if (isLocalPilotProfile(profile) && releasePilotModels) {
            try {
              setPilotMessage('Libération Ollama après « ' + profile.name + ' »…');
              await releasePilotModels(configuration, 'analysis');
            } catch (cause) {
              pilotMemoryErrorRef.current = 'Impossible de libérer « ' + profile.name +
                ' ». Benchmark interrompu pour protéger la RAM : ' +
                (cause instanceof Error ? cause.message : String(cause));
              pilotStopRef.current = true;
            }
          }
        }
      }
      setPilotMessage(pilotMemoryErrorRef.current ??
        (pilotStopRef.current ? 'Benchmark interrompu. Les mesures terminées restent exportables.'
          : 'Benchmark terminé : comparez les durées et la qualité avant toute optimisation des corrections.'));
    } finally {
      setPilotCurrentCase(null);
      setPilotBusy(false);
    }
  }

  function combinedPilotReport() {
    const createdAt = new Date().toISOString();
    const baseReport = buildPilotReport(pilotRuns, createdAt, pilotConcurrencyRuns);
    const hasOtherPilotResults = pilotRuns.length || pilotConcurrencyRuns.length;
    const contractReport = pilotContractRuns.length ? buildQuestionContractReport(pilotContractRuns, createdAt) : null;
    const repeatabilityReport = pilotRepeatabilityRuns.length
      ? buildQuestionContractRepeatabilityReport(pilotRepeatabilityRuns, createdAt, pilotRepeatabilityPlanned, pilotRepeatabilitySuite) : null;
    if (repeatabilityReport && !contractReport && !hasOtherPilotResults) return repeatabilityReport;
    if (contractReport && !repeatabilityReport && !hasOtherPilotResults) return contractReport;
    return {
      ...(hasOtherPilotResults ? { pilot: baseReport } : {}),
      ...(contractReport ? { questionContractPilot: contractReport } : {}),
      ...(repeatabilityReport ? { questionContractRepeatability: repeatabilityReport } : {}),
    };
  }

  function exportPilotReport() {
    if (!pilotRuns.length && !pilotConcurrencyRuns.length && !pilotContractRuns.length && !pilotRepeatabilityRuns.length) return;
    const report = combinedPilotReport();
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'companion-protocole-biologie-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    setPilotMessage('Rapport JSON exporté. Il ne contient ni images, ni identifiants de connexion.');
  }

  async function copyPilotReport() {
    if (!pilotRuns.length && !pilotConcurrencyRuns.length && !pilotContractRuns.length && !pilotRepeatabilityRuns.length) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(combinedPilotReport(), null, 2));
      setPilotMessage('Rapport copié dans le presse-papiers : collez-le dans notre conversation pour l’analyse.');
    } catch {
      setPilotMessage('Copie bloquée par le navigateur. Utilisez « Exporter JSON complet » pour joindre le fichier.');
    }
  }

  return {
    pilotEnabled, pilotRuns, pilotContractRuns, pilotRepeatabilityRuns, pilotRepeatabilityPlanned,
    pilotRepeatabilitySuite, pilotRepeatabilityProgress, pilotConcurrencyRuns, biologyRadarHistory,
    preparePilotProtocol, uploadPilotImages, runPilotProtocol, runPilotQuestionContractBenchmark,
    runPilotRepeatabilityBenchmark, runPilotConcurrencyBenchmark, exportPilotReport, copyPilotReport,
  };
}
