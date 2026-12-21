import { gradingFailureOf, type GradingCallFailure } from '../../shared/domain/gradingDiagnostics.ts';
import { subscribeGradingDiagnostics } from '../../shared/ports/gradingDiagnostics.ts';
import {
  correctScientificDiagramDirect, mergeScientificDiagramCriteria, parseGradingProposal,
  partitionScientificRubric, routeScientificPages, transcribeSubjectReference, validateRubric,
  type CorrectionWorkspaceService, type DiagnosticModelResult, type GradingProposal,
  type GradingModelSettings, type Rubric, type ScientificDiagramAnalysisService,
} from '../../correction/api/index.ts';
import type { ExecutionProfile } from '../../ai-engine/api/profile.ts';
import type { ScheduledAiCall } from '../../ai-engine/api/execution.ts';
import type { ResponsesRoundMetrics } from '../../shared/domain/sharedResponsesContext.ts';
import { projectExecutionProfile } from '../../ai-engine/api/legacyProfile.ts';
import type { AiModelConfiguration } from '../../shared/domain/aiModelProfiles.ts';
import { configuredMethod, isHybridMethod } from '../../shared/domain/aiConfigurationCompatibility.ts';
import { resolveCriterionLevel } from '../../shared/domain/concurrencyCalibration.ts';
import { resolveDiagramGranularity } from '../../shared/domain/criterionConcurrency.ts';
import { referenceQuestion, type ReferenceArm, type ReferenceExample } from '../domain/referenceComparison.ts';
import { aiTransport, isPrivateInferenceEndpoint } from '../../shared/domain/lmStudioTransport.ts';
import { supportsSharedResponsesContext } from '../../shared/domain/sharedResponsesContext.ts';
import type { ImageInput } from '../../shared/domain/imageInput.ts';
import {
  assessCampaign, measureProposal, validationTargets, type ValidationCategory,
} from '../domain/experimentalValidation.ts';
import type { DiagramImageGradingInput } from '../../correction/api/index.ts';

import { planSavedDiagramEvaluation } from '../domain/savedDiagramEvaluation.ts';
import type { AiModelProfile } from '../../shared/domain/aiModelProfiles.ts';
import type { ExperimentalCampaign, ExperimentalTrial } from '../domain/experimentalCampaign.ts';
export type { ExperimentalCampaign, ExperimentalTrial } from '../domain/experimentalCampaign.ts';

export interface ExperimentalCopy { grade?: number; id: string; images: ImageInput[]; reference: Array<number | null> }
export interface ExperimentalInput {
  category: ValidationCategory;
  question: string;
  rubric: Rubric;
  subjectImages: ImageInput[];
  copies: ExperimentalCopy[];
  configuration: AiModelConfiguration;
  compareReferences?: boolean;
  repetitions: number;
  classroomCorpus: boolean;
  runtime: string;
  quantization: string;
  savedDiagramProfile?: AiModelProfile;
}
export type ExperimentalGateway = Pick<CorrectionWorkspaceService, 'createProvider' | 'checkReady' | 'probeVisualChoice' | 'probeVisualLogprobs'>;
type Progress = { current: number; total: number; phase: string; calls: number };

function planExperiment(input: ExperimentalInput) {
  const saved = input.savedDiagramProfile && planSavedDiagramEvaluation(input.savedDiagramProfile);
  if (saved && (input.category !== 'diagram' || saved.issue))
    throw new Error(saved.issue ?? 'Ce parcours est réservé aux schémas scientifiques.');
  const configuration = saved?.requested ?? input.configuration;
  const { textCriteria, diagramCriteria } = partitionScientificRubric(input.rubric);
  const usesDiagrams = input.category !== 'biology';
  const directDecision = configuration.correctionMethod === 'visual-decision';
  const publishedMethod = configuredMethod(configuration);
  const hybrid = isHybridMethod(publishedMethod);
  const criterionByCriterion = configuration.criterionByCriterion || hybrid;
  const sharedResponsesCorrection = usesDiagrams && configuration.sharedResponsesLab === true
    && publishedMethod !== 'hybrid-logprobs' && criterionByCriterion && supportsSharedResponsesContext(configuration);
  const level = usesDiagrams && criterionByCriterion && configuration.multimodalPrefixMode !== 'sequential'
    ? resolveCriterionLevel(configuration, diagramCriteria.length) : 1;
  const granularity = configuration.hybridVisualChoice || sharedResponsesCorrection ? 'subcriterion'
    : resolveDiagramGranularity(configuration.diagramGranularity, level, diagramCriteria.length);
  const applied = saved?.applied ?? { ...configuration, criterionByCriterion, sharedResponsesCorrection, criterionConcurrency: level, diagramGranularity: granularity };
  const projected = projectExecutionProfile(applied, 'primary', saved?.level ?? level, 'correction');
  const generation = saved ? { connectionId: 'primary', model: applied.analysisModel } : projected.roles.generation;
  const profile: ExecutionProfile = {
    ...projected,
    roles: {
      generation,
      ...(usesDiagrams && { diagram: generation }),
      ...(publishedMethod !== 'generative' && { decision: projected.roles.decision }),
      ...(projected.roles.transcription && { transcription: projected.roles.transcription }),
    },
    validatedWorkload: input.category === 'biology' ? 'standard' : input.category,
    validatedTransport: aiTransport(configuration.apiCompatible, configuration.endpoint),
  };
  // Publication only covers settings representable and executed by both use cases.
  const limitations: string[] = [];
  if (configuration.diagnosticStrategy !== 'single') limitations.push('Comparaison et arbitrage réservés au Laboratoire.');
  if (input.category !== 'diagram' && (hybrid || !configuration.criterionByCriterion))
    limitations.push('La partie textuelle doit être évaluée par critère avec la stratégie publiée.');
  if (usesDiagrams && (directDecision || configuration.correctionMethod === 'decision'))
    limitations.push('La décision native globale ne correspond pas au parcours scientifique de Correction.');
  if (!usesDiagrams && (configuration.smartZoom || configuration.sharedResponsesLab))
    limitations.push('Le zoom et le contexte mère concernent le parcours scientifique.');
  if (configuration.sharedResponsesLab && !applied.sharedResponsesCorrection)
    limitations.push('Le contexte mère demandé n’a pas été appliqué.');
  if (configuration.transcriptionTokenLimit !== 2048 || configuration.transcriptionPromptMode !== 'auto'
    || configuration.transcriptionPenaltyParameter !== 'none' || configuration.transcriptionRepeatPenalty !== 1.05
    || configuration.transcriptionFrequencyPenalty !== 0)
    limitations.push('Le profil v1 ne transporte pas les réglages personnalisés de transcription.');
  return { applied, profile, textCriteria, diagramCriteria, directDecision, limitations };
}

async function runCopy(
  input: ExperimentalInput, images: ImageInput[], plan: ReturnType<typeof planExperiment>, gateway: ExperimentalGateway,
  classifier: Pick<ScientificDiagramAnalysisService, 'classifyPages'>,
  signal: AbortSignal, report: (phase: string) => void, diagnostic: (result: DiagnosticModelResult) => void,
  diagramCallbacks: Pick<DiagramImageGradingInput, 'onActiveDiagramWorkers' | 'onResponsesRound' | 'onAiCall' | 'diagnosticCorrectionId'>,
): Promise<GradingProposal> {
  const { applied: configuration, textCriteria, diagramCriteria, directDecision } = plan;
  const wholeCopy = directDecision || input.category === 'biology' || configuration.correctionMethod === 'decision';
  const settings: GradingModelSettings = {
    ...configuration,
    thinking: configuration.analysisThinking,
    thinkingLevel: configuration.analysisThinking ? configuration.analysisReasoningEffort : undefined,
  };
  const provider = gateway.createProvider(settings);
  const pages = images.map((_, index) => index + 1);
  let textPages = pages;
  let diagramPages = input.category === 'diagram' ? pages : [];
  if (input.category === 'mixed' && !wholeCopy) {
    report('Détection des pages de schéma');
    const routing = routeScientificPages(await classifier.classifyPages({
      images, model: configuration.visionModel, endpoint: configuration.endpoint, apiCompatible: configuration.apiCompatible,
      apiKey: configuration.apiKey, omitReasoningParameter: configuration.omitReasoningParameter,
      onDiagnosticResult: diagnostic, signal,
    }), images.length);
    textPages = routing.textPageNumbers;
    diagramPages = routing.diagramPageNumbers;
  }
  let subjectTranscription: string | undefined;
  if ((diagramPages.length || directDecision) && input.subjectImages.length) {
    report('Lecture du sujet');
    const subjectProvider = directDecision ? gateway.createProvider({ ...settings, correctionMethod: 'generative' }) : provider;
    subjectTranscription = await transcribeSubjectReference(subjectProvider, input.subjectImages, signal, diagnostic);
  }
  let diagram: GradingProposal | undefined;
  if (diagramPages.length && !directDecision && configuration.correctionMethod === 'generative') {
    report('Notation des schémas');
    diagram = await correctScientificDiagramDirect(gateway, {
      images: diagramPages.map(page => images[page - 1]),
      rubric: { ...input.rubric, criteria: diagramCriteria.map(item => ({ ...item, analysisMode: 'scientific-diagram' })) },
      question: subjectTranscription ? input.question + '\nSujet de référence : ' + subjectTranscription : input.question,
      configuration, signal, onDiagnosticResult: diagnostic, ...diagramCallbacks,
    });
  }
  const textRubric = wholeCopy ? input.rubric : { ...input.rubric, criteria: textCriteria };
  let textProposal: GradingProposal | null = null;
  if (textPages.length && textRubric.criteria.length) {
    report('Lecture et notation');
    await gateway.checkReady({ ...settings, model: configuration.analysisModel }, signal);
    let transcription: string | undefined;
    const raw = await provider.generate({
      question: input.question, images: textPages.map(page => images[page - 1]), pageNumbers: textPages,
      totalPageCount: images.length, rubric: JSON.stringify(textRubric, null, 2),
      subjectImages: directDecision ? undefined : input.subjectImages, subjectTranscription, directVisualDecision: directDecision,
    }, undefined, stage => report(stage === 'reading' ? 'Lecture de la copie' : 'Notation des critères'),
    (text, kind) => { if (!kind || kind === 'copy') transcription = text; },
    diagnostic, undefined, undefined, undefined, signal);
    textProposal = parseGradingProposal(raw, textRubric, configuration.correctionMethod === 'generative' ? transcription : undefined);
  }
  signal.throwIfAborted();
  if (wholeCopy && textProposal) return textProposal;
  if (input.category === 'diagram' && diagram) return diagram;
  return mergeScientificDiagramCriteria(input.rubric, textProposal, null, diagram ? { proposal: diagram, sourcePages: diagramPages } : undefined);
}

async function fingerprint(value: unknown): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

function snapshot(configuration: AiModelConfiguration) {
  const { apiKey: _key, endpoint, ...parameters } = configuration;
  return { ...parameters, transport: aiTransport(configuration.apiCompatible, endpoint) };
}

export async function runExperimentalCorrection(
  input: ExperimentalInput, gateway: ExperimentalGateway, classifier: Pick<ScientificDiagramAnalysisService, 'classifyPages'>,
  signal: AbortSignal, onProgress: (progress: Progress) => void,
): Promise<ExperimentalCampaign> {
  const validation = validateRubric(input.rubric);
  if (!validation.valid) throw new Error(validation.errors.join(' '));
  if (!Number.isInteger(input.repetitions) || input.repetitions < 1 || input.repetitions > 3) throw new Error('Choisissez entre une et trois répétitions par copie.');
  if (!input.copies.length || new Set(input.copies.map(copy => copy.id)).size !== input.copies.length || input.copies.some(copy => !copy.images.length)) throw new Error('Ajoutez les pages de chaque copie de test.');
  if (!input.question.trim() && !input.subjectImages.length) throw new Error('Saisissez ou importez le sujet.');
  if (!input.configuration.analysisModel.trim()) throw new Error('Sélectionnez un modèle d’analyse dans les configurations expertes.');
  const question = input.question.trim() || 'Évaluez la copie selon le sujet de référence et le barème fourni.';
  const targets = validationTargets(input.rubric);
  const plan = planExperiment(input);
  const { textCriteria, diagramCriteria } = plan;
  if ((input.category === 'biology' && diagramCriteria.length) || (input.category === 'diagram' && textCriteria.length)
      || (input.category === 'mixed' && (!textCriteria.length || !diagramCriteria.length))) {
    throw new Error('Le type de devoir doit correspondre aux critères textuels et scientifiques du barème.');
  }

  const references = Object.fromEntries(input.copies.flatMap(copy => {
    if (copy.reference.every(value => value === null)) return [];
    if (copy.reference.length !== targets.length || copy.reference.some((value, index) =>
      value === null || !Number.isFinite(value) || value < Math.min(0, targets[index].max) || value > Math.max(0, targets[index].max)))
      throw new Error('Renseignez une note de référence valide pour chaque critère ou sous-critère.');
    return [[copy.id, copy.reference as number[]]];
  }));
  const corpus = await Promise.all(input.copies.map(async copy => ({
    image: await fingerprint(copy.images.map(image => image.base64)), reference: references[copy.id],
  })));
  const distinctCopies = new Set(corpus.map(copy => copy.image)).size;
  const grades: Record<string, number> = {};
  const examples = new Map<string, ReferenceExample>();
  let calls = 0;
  const total = input.copies.length * input.repetitions * (input.compareReferences ? 2 : 1);
  if (input.compareReferences) {
    if (!isPrivateInferenceEndpoint(input.configuration.endpoint)) throw new Error('Choisissez une connexion locale pour comparer les copies corrigées.');
    const pages = input.copies.flatMap(copy => copy.images.map(image => image.base64));
    if (distinctCopies < 2 || new Set(pages).size !== pages.length) throw new Error('Ajoutez au moins deux copies distinctes, sans page commune.');
    for (const copy of input.copies) {
      const detailed = references[copy.id]?.reduce((sum, score) => sum + score, 0);
      const grade = copy.grade ?? detailed;
      if (copy.grade !== undefined && detailed !== undefined && Math.abs(copy.grade - detailed) > 0.00001)
        throw new Error('La note globale doit correspondre au détail des points.');
      if (grade === undefined || !Number.isFinite(grade) || grade < 0 || grade > validation.maximumPoints)
        throw new Error('Renseignez une note globale ou le détail des points pour chaque copie.');
      grades[copy.id] = grade;
    }
    const reader = gateway.createProvider({ ...input.configuration, visionModel: input.configuration.visionModel || input.configuration.analysisModel });
    for (const [index, copy] of input.copies.entries()) {
      signal.throwIfAborted();
      onProgress({ current: 0, total, calls, phase: `Lecture de la copie de référence ${index + 1}/${input.copies.length}` });
      const response = await reader.generate({ question, images: copy.images, rubric: JSON.stringify(input.rubric), visionOnly: true },
        undefined, undefined, undefined, diagnostic => { calls += diagnostic.requestCount ?? 1; }, undefined, undefined, undefined, signal);
      signal.throwIfAborted();
      if (!response.trim()) throw new Error(`La transcription de la copie ${index + 1} est vide.`);
      examples.set(copy.id, { response, marks: { total: grades[copy.id], criteria: references[copy.id]?.map((points, i) => ({ criterion: targets[i].label, points })) } });
    }
  }
  const corpusId = await fingerprint([input.category, question, input.subjectImages.map(image => image.base64),
    input.rubric, corpus.map((copy, i) => JSON.stringify(input.compareReferences ? { ...copy, grade: grades[input.copies[i].id] } : copy)).sort()]);
  const trials: ExperimentalTrial[] = [];
  let sharedContextTrials = 0;
  for (let repetition = 1; repetition <= input.repetitions; repetition += 1) {
    const schedule = input.copies.flatMap((copy, index) => {
      const arms: (ReferenceArm | undefined)[] = input.compareReferences ? ['baseline', 'examples'] : [undefined];
      if ((index + repetition) % 2 === 0) arms.reverse();
      return arms.map(arm => ({ copy, arm }));
    });
    for (const { copy, arm } of schedule) {
      signal.throwIfAborted();
      const elapsedFrom = performance.now();
      const diagnostics: DiagnosticModelResult[] = [];
      let peakWorkers = 0;
      let callCount = 0;
      const scheduledCalls: ScheduledAiCall[] = [];
      const responses: ResponsesRoundMetrics[] = [];
      let phase = 'Préparation';
      const report = (next: string) => {
        phase = next;
        onProgress({ current: trials.length + 1, total, phase: arm ? (arm === 'baseline' ? 'Sans exemples · ' : 'Avec exemples · ') + phase : phase, calls });
      };
      report(phase);
      let proposal: GradingProposal | undefined;
      let errorMessage: string | undefined;
      const diagnosticCorrectionId = crypto.randomUUID();
      const finalFailures = new Set<GradingCallFailure>();
      const unsubscribe = subscribeGradingDiagnostics(event => {
        if (event.type === 'result' && event.target.correctionId === diagnosticCorrectionId && event.result === 'failed') {
          finalFailures.add(event.failure ?? 'engine');
        }
      });
      try {
        let trialInput = { ...input, question };
        if (arm === 'examples') {
          const criteria = input.rubric.criteria.map(criterion => {
            const contract = criterion.correctionContract;
            if (!contract?.question) return criterion;
            return { ...criterion, correctionContract: { ...contract, question: { ...contract.question,
              instruction: referenceQuestion(contract.question.instruction, copy.id, examples) } } };
          });
          trialInput = { ...input, question: referenceQuestion(question, copy.id, examples), rubric: { ...input.rubric, criteria } };
        }
        proposal = await runCopy(trialInput, copy.images, arm === 'examples' ? planExperiment(trialInput) : plan, gateway, classifier, signal, report, result => {
          if (signal.aborted) return;
          diagnostics.push(result);
          callCount += result.requestCount ?? 1;
          calls += result.requestCount ?? 1;
          report(phase);
        }, {
          diagnosticCorrectionId,
          onActiveDiagramWorkers: count => { peakWorkers = Math.max(peakWorkers, count); },
          onAiCall: call => { if (!signal.aborted) scheduledCalls.push(call); },
          onResponsesRound: round => { if (!signal.aborted) responses.push(round); },
        });
      } catch (cause) {
        signal.throwIfAborted();
        errorMessage = cause instanceof Error ? cause.message : 'La correction a échoué.';
        if (!finalFailures.size) finalFailures.add(gradingFailureOf(cause));
      } finally {
        unsubscribe();
      }
      if (responses.some(round => round.role === 'child' && !round.error && round.status !== undefined && round.status < 400)) sharedContextTrials += 1;
      trials.push({
        ...(arm && { arm }), copy: copy.id, repetition, elapsedMs: Math.round(performance.now() - elapsedFrom),
        error: finalFailures.size > 0, errorMessage, finalFailures: [...finalFailures],
        intervention: !proposal || Boolean(proposal.scoreIncomplete || proposal.questionsForTeacher.length ||
          proposal.criteria.some(item => item.confidence === 'low' || item.questionForTeacher ||
            item.subcriteria?.some(leaf => leaf.questionForTeacher || leaf.evidenceStatus === 'needs-review'))),
        scores: measureProposal(targets, proposal), proposal, diagnostics, peakWorkers, scheduledCalls, responses, calls: callCount,
      });
    }
  }
  const assessment = !input.compareReferences && Object.keys(references).length === input.copies.length
    ? assessCampaign(targets, references, trials) : undefined;
  const issues = [...plan.limitations];
  if (input.compareReferences) issues.push('Comparaison réservée au Laboratoire.');
  if (trials.some(trial => trial.finalFailures?.some(stage => stage === 'engine' || stage === 'provider' || stage === 'transport'))) {
    issues.push('Campagne non concluante : des incidents techniques ont empêché certaines mesures. Ne pas les interpréter comme des notes du modèle.');
  }
  if (!input.compareReferences && (!input.classroomCorpus || distinctCopies !== input.copies.length))
    issues.push('La validation exige des copies de classe distinctes et anonymisées.');
  if (!input.compareReferences && (!input.runtime.trim() || !input.quantization.trim())) issues.push('Renseignez le moteur et la quantification utilisés.');
  if (plan.profile.parameters?.sharedContext && sharedContextTrials !== total) issues.push('La réutilisation du contexte mère n’a pas été observée.');
  if (!input.compareReferences && !assessment?.passes) issues.push('Les références et les seuils de validation ne sont pas atteints.');
  return {
    id: crypto.randomUUID(), createdAt: new Date().toISOString(), category: input.category,
    ...(input.compareReferences && { referenceGrades: grades }), corpusId, targets, references, trials, assessment, issues, profile: plan.profile,
    requested: snapshot(input.savedDiagramProfile?.configuration ?? input.configuration), applied: snapshot(plan.applied),
    observed: { sharedContextTrials, calls },
    runtime: input.runtime.trim(), quantization: input.quantization.trim(),
    ...(input.savedDiagramProfile && { savedDiagramProfile: { id: input.savedDiagramProfile.id, name: input.savedDiagramProfile.name, updatedAt: input.savedDiagramProfile.updatedAt } }),
  };
}

