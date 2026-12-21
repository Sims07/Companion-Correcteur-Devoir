import { ModelUnresponsiveError, withModelInactivityTimeout } from './modelInactivity.ts';
import { correctScientificDiagramDirect } from './directScientificDiagramCorrection.ts';
import { hasAdoptedDiagramStrategy, operationalAiConfiguration } from '../domain/operationalConfiguration.ts';
import { supportsSharedResponsesContext } from '../../shared/domain/sharedResponsesContext.ts';
import { resolveDiagramGranularity } from '../../shared/domain/criterionConcurrency.ts';
import { resolveCriterionLevel } from '../../shared/domain/concurrencyCalibration.ts';
import { parseGradingProposal, toReviewedCriteria } from '../domain/grading.ts';
import { createDecisionDiagramShortcut } from '../ports/decisionDiagramShortcut.ts';
import { canUseHybridVisualLogprobs, createHybridDiagramShortcut } from '../ports/hybridDiagramShortcut.ts';
import { gradeDiagramImages } from '../ports/gradeDiagramImages.ts';
import { directDiagramAssignmentIssue } from '../domain/directDiagramAssignment.ts';

import { type BackgroundCorrectionJob } from '../domain/backgroundCorrection.ts';
import type { BackgroundCorrectionRepository } from '../ports/backgroundCorrectionRepository.ts';
import type { GradingProgressEvent, GradingModelSettings } from '../ports/aiProvider.ts';
import type { GradingModelGateway } from '../ports/correctionWorkspace.ts';
import { resolveIdentifiedCopyLabel, type StudentIdentity } from '../domain/studentIdentity.ts';
import { partitionScientificRubric, mergeScientificDiagramCriteria } from '../domain/scientificRubricRouting.ts';
import { mergeDecisionScientificDiagramCriteria } from '../domain/scientificDiagramDecisions.ts';
import { routeScientificPages } from '../domain/scientificPageClassification.ts';
import type { ScientificDiagramAnalyzer } from '../ports/scientificDiagramAnalysis.ts';

import { remainingRubric, mergeCriteria, createProposal } from './backgroundProposal.ts';
import type { createSubjectReadingCache } from './subjectReadingCache.ts';

interface CopyExecution {
  repository: BackgroundCorrectionRepository;
  workspace: GradingModelGateway;
  diagramAnalysis?: ScientificDiagramAnalyzer;
  persist: (job: BackgroundCorrectionJob) => Promise<void>;
  subjects: ReturnType<typeof createSubjectReadingCache>;
  isPaused: () => boolean;
  requestAbortController: AbortController;
}

export async function processBackgroundCopy(job: BackgroundCorrectionJob, assignmentSettings: GradingModelSettings, {
  repository, workspace, diagramAnalysis, persist, subjects, isPaused, requestAbortController,
}: CopyExecution) {
  const { getSubjectCacheKey, rememberSubject, readSubject } = subjects;
  const executionSnapshot = job.executionSnapshot ?? assignmentSettings.executionSnapshot;
  const jobSettings: GradingModelSettings = executionSnapshot
    ? job.gradingFlow === 'scientific-diagram-direct' ? executionSnapshot.diagram : executionSnapshot.standard
    : assignmentSettings;
  const diagramSettings = executionSnapshot?.diagram ?? jobSettings;
  const fingerprint = job.imageFingerprint ?? await repository.fingerprintImages(job.images);
  const cachedTranscription = job.transcription ?? null;
  let current: BackgroundCorrectionJob = {
    ...job,
    executionSnapshot,
    correctionMethod: executionSnapshot ? jobSettings.correctionMethod : job.correctionMethod,
    visionModel: jobSettings.visionModel?.trim() || job.visionModel,
    analysisModel: jobSettings.analysisModel?.trim() || job.analysisModel,
    thinking: jobSettings.thinking ?? job.thinking,
    imageFingerprint: fingerprint,
    transcription: cachedTranscription,
    activeCriterionId: null,
    status: 'processing',
    phase: cachedTranscription ? 'grading' : 'preparation',
    updatedAt: new Date().toISOString(),
    error: null,
  };
  await persist(current);
  const fallbackIds = new Set(current.diagramFallbacks ?? []);
  const noteDiagramFallback = (id: string) => {
    fallbackIds.add(id);
    current = { ...current, diagramFallbacks: [...fallbackIds] };
  };
  try {
    if (current.gradingFlow === 'scientific-diagram-direct') {
      // A scientific diagram assignment uses the same one-pass vision
      // engine as the laboratory, never OCR or double analysis.
      const split = Boolean(current.retryDiagramCriterionId) || jobSettings.criterionByCriterion === true
        || current.partialCriteria.length > 0 || jobSettings.hybridVisualLogprobs === true || jobSettings.hybridVisualChoice === true;
      current = { ...current, phase: 'grading', criterionByCriterion: split,
        activeCriterionId: null, updatedAt: new Date().toISOString() };
      await persist(current);
      // Use the exact direct-image provider contract. There is no OCR
      // pass and no separate scientific diagram analysis request.
      const method = jobSettings.correctionMethod ?? current.correctionMethod ?? 'generative';
      const issue = directDiagramAssignmentIssue(current.rubric, {
        endpoint: jobSettings.endpoint,
        analysisModel: jobSettings.analysisModel ?? current.analysisModel,
        correctionMethod: method,
      });
      if (issue) throw new Error(issue);
      const model = jobSettings.analysisModel ?? current.analysisModel;
      if (jobSettings.hybridVisualChoice && !canUseHybridVisualLogprobs({ ...jobSettings, analysisModel: model, correctionMethod: method })) {
        throw new Error('La correction hybride sans logprobs nécessite un profil génératif compatible Responses local.');
      }
      const shortcut = jobSettings.hybridVisualChoice && !current.retryDiagramCriterionId
        ? createDecisionDiagramShortcut({ ...jobSettings, analysisModel: model, correctionMethod: method },
          current.images, current.question, workspace.probeVisualChoice?.bind(workspace))
        : createHybridDiagramShortcut({
          ...jobSettings, analysisModel: model, correctionMethod: method,
          // A teacher explicitly retrying a criterion requests a full analysis.
          hybridVisualLogprobs: !current.retryDiagramCriterionId && jobSettings.hybridVisualLogprobs === true,
        }, current.images, current.question, workspace.probeVisualLogprobs?.bind(workspace));
      await withModelInactivityTimeout(requestAbortController, () =>
        workspace.checkReady({ ...jobSettings, model }));
      if (requestAbortController.signal.aborted) throw new DOMException('Traitement interrompu.', 'AbortError');
      const createProvider = () => workspace.createProvider({
        ...jobSettings,
        visionModel: current.visionModel,
        analysisModel: model,
        thinking: current.thinking,
        criterionByCriterion: split,
        correctionMethod: 'generative',
        diagnosticStrategy: 'single',
      });
      const previous = current.partialCriteria;
      const outstanding = remainingRubric(current.rubric, previous.filter(
        criterion => criterion.assessmentStatus !== 'not-evaluated'));
      const requested = current.retryDiagramCriterionId
        ? { ...outstanding, criteria: outstanding.criteria.filter(criterion => criterion.id === current.retryDiagramCriterionId) }
        : outstanding;
      const signal = requestAbortController.signal;
      let progressWrite = Promise.resolve();
      const saveProgress = async (activeCriterionId: string | null, criteria: BackgroundCorrectionJob['partialCriteria']) => {
        signal.throwIfAborted();
        const partialCriteria = mergeCriteria(current.partialCriteria, criteria);
        current = { ...current, activeCriterionId, partialCriteria,
          completedCriteria: partialCriteria.filter(criterion => criterion.assessmentStatus !== 'not-evaluated').length,
          updatedAt: new Date().toISOString() };
        await persist(current);
      };
      const updateProgress = (id: string | null, criteria: BackgroundCorrectionJob['partialCriteria']) => {
        progressWrite = progressWrite.then(() => saveProgress(id, criteria));
        return progressWrite;
      };
      const level = resolveCriterionLevel({
        ...jobSettings, analysisModel: model, apiCompatible: !!jobSettings.apiCompatible,
        analysisThinking: !!current.thinking, analysisReasoningEffort: jobSettings.thinkingLevel,
      }, current.rubric.criteria.length);
      const localSharedDiagramContext = split && jobSettings.sharedResponsesCorrection === true &&
        !jobSettings.hybridVisualLogprobs && supportsSharedResponsesContext(jobSettings);
      const granularity = jobSettings.hybridVisualChoice || localSharedDiagramContext ? 'subcriterion' : resolveDiagramGranularity(jobSettings.diagramGranularity, level, current.rubric.criteria.length);
      if (jobSettings.smartZoom && !current.inspectionCheckpoint) {
        current = { ...current, inspectionCheckpoint: { copy: { used: 0, limit: jobSettings.smartZoomCopyBudget ?? 12 }, leaves: {} } };
      }
      const assessment = requested.criteria.length > 0
        ? await withModelInactivityTimeout(requestAbortController, markActivity => gradeDiagramImages(createProvider(), {
          execution: { level, granularity, createProvider,
            ...(executionSnapshot?.diagram.independentDiagramContext && { contextMode: 'independent' as const }) },
          historicalZoom: executionSnapshot?.diagram.historicalZoom,
          reviewDiagramFacts: executionSnapshot?.diagram.reviewDiagramFacts,
          onGenerativeDiagramLeaf: noteDiagramFallback,
          callScheduling: jobSettings.callScheduling, localSharedDiagramContext,
          assignmentId: current.assignmentId, copyId: current.id,
          multimodalPrefixMode: jobSettings.multimodalPrefixMode,
          previousCriteria: previous, inspectionCheckpoint: current.inspectionCheckpoint,
          inspectionConcurrency: jobSettings.inspectionConcurrency,
          smartZoomCopyBudget: jobSettings.smartZoomCopyBudget, smartZoomRejections: jobSettings.smartZoomRejections,
          onSubcriterion: event => { markActivity(); return updateProgress(null, event.proposal ? [event.proposal] : []); },
          question: current.question, images: current.images, rubric: requested, signal,
          onCriterion: (index, _title, result) => {
            markActivity();
            return updateProgress(result ? null : requested.criteria[index]!.id, result?.criteria ?? []);
          },
          onCriterionFailure: async () => {
            markActivity();
            await updateProgress(null, []);
          },
        }, split, markActivity, jobSettings.smartZoom === true, shortcut))
        : null;
      signal.throwIfAborted();
      const partialCriteria = mergeCriteria(previous, assessment?.criteria ?? []);
      const proposal = assessment && previous.length === 0 && requested.criteria.length === current.rubric.criteria.length
        ? assessment
        : createProposal(current.rubric, partialCriteria);
      const complete = !proposal.scoreIncomplete;
      const reviewDraft = current.reviewDraft && toReviewedCriteria(proposal).map(criterion =>
        current.reviewDraft?.find(item => item.criterionId === criterion.criterionId
          && item.assessmentStatus !== 'not-evaluated') ?? criterion);
      await persist({
        ...current,
        transcription: null,
        partialCriteria: proposal.criteria,
        completedPages: current.images.length,
        completedCriteria: proposal.criteria.filter(criterion => criterion.assessmentStatus !== 'not-evaluated').length,
        activeCriterionId: null,
        retryDiagramCriterionId: undefined,
        proposal,
        reviewDraft,
        status: complete ? 'ready' : 'needs-review',
        phase: 'complete',
        updatedAt: new Date().toISOString(),
        error: complete ? null : 'Certains critères restent à évaluer. Vous pouvez les relancer individuellement.',
      });

      return;
    }
    const subjectCacheKey = await getSubjectCacheKey(current, jobSettings);
    if (subjectCacheKey && !current.subjectTranscription) {
      // Only cache OCR observed from this session, not an unverified
      // subjectTranscription supplied by an older saved job.
      const reusableSubject = readSubject(subjectCacheKey);
      if (reusableSubject) {
        current = { ...current, subjectTranscription: reusableSubject, updatedAt: new Date().toISOString() };
        await persist(current);
      }
    }
    let textPageNumbers = current.images.map((_, index) => index + 1);
    const visualRubric = partitionScientificRubric(current.rubric);
    if (visualRubric.diagramCriteria.length > 0) {
      if (current.correctionMode === 'separate' && !current.subjectTranscription && current.subjectImages.length > 0) {
        const reader = workspace.createProvider({ ...jobSettings, visionModel: current.visionModel, analysisModel: current.analysisModel, thinking: current.thinking });
        const subject = await withModelInactivityTimeout(requestAbortController, () => reader.generate({
          question: 'Transcrire fidèlement le sujet de référence sans résoudre les exercices.',
          rubric: '{"title":"Sujet de référence","criteria":[]}',
          images: current.subjectImages,
          subjectImages: current.subjectImages,
          visionOnly: true,
          subjectOnly: true,
        }, undefined, undefined, undefined, undefined, undefined, undefined, undefined, requestAbortController.signal));
        if (!subject.trim()) throw new Error('Le sujet de référence n’a pas pu être lu : aucune note ne peut en dépendre.');
        rememberSubject(subjectCacheKey, subject);
        current = { ...current, subjectTranscription: subject, updatedAt: new Date().toISOString() };
        await persist(current);
      }
      if (!diagramAnalysis) throw new Error('Le parcours de correction des schémas scientifiques n’est pas configuré. Aucune note visuelle ne sera estimée à partir de la seule transcription.');
      let classifications = current.scientificPageClassifications;
      if (!classifications || classifications.length !== current.images.length) {
        // Older cached transcriptions may include pages that must now be assessed visually.
        current = { ...current, transcription: null, scientificDiagramAnalysis: null, phase: 'preparation' };
        classifications = await withModelInactivityTimeout(requestAbortController, () => diagramAnalysis.classifyPages({
          images: current.images,
          model: current.visionModel,
          endpoint: jobSettings.endpoint,
          apiKey: jobSettings.apiKey ?? '',
          apiCompatible: jobSettings.apiCompatible,
          signal: requestAbortController.signal,
        }));
      }
      const routing = routeScientificPages(classifications, current.images.length);
      textPageNumbers = routing.textPageNumbers;
      const transcriptionPageNumbersKey = textPageNumbers.join('|');
      if (current.transcriptionPageNumbers?.join('|') !== transcriptionPageNumbersKey) {
        current = {
          ...current,
          transcription: null,
          transcriptionPageNumbers: textPageNumbers,
        };
      }
      let visualAnalysis = current.scientificDiagramAnalysis ?? null;
      const diagramRubric = remainingRubric({ ...current.rubric, criteria: visualRubric.diagramCriteria }, current.partialCriteria);
      let gradedDiagrams: Parameters<typeof mergeScientificDiagramCriteria>[3];
      if (routing.diagramPageNumbers.length > 0 && diagramRubric.criteria.length > 0) {
        const images = routing.diagramPageNumbers.map((pageNumber) => current.images[pageNumber - 1]);
        try {
          if (executionSnapshot && hasAdoptedDiagramStrategy(executionSnapshot)) {
            const visualProposal = await withModelInactivityTimeout(requestAbortController, (onActivity) =>
              correctScientificDiagramDirect(workspace, {
                images, assignmentId: current.assignmentId, copyId: current.id,
                rubric: { ...diagramRubric, criteria: diagramRubric.criteria.map(criterion => ({ ...criterion, analysisMode: 'scientific-diagram' })) },
                question: current.subjectTranscription
                  ? current.question + '\nSujet de référence : ' + current.subjectTranscription : current.question,
                configuration: operationalAiConfiguration(executionSnapshot.diagram),
                signal: requestAbortController.signal, onActivity, onGenerativeDiagramLeaf: noteDiagramFallback,
              }));
            gradedDiagrams = { proposal: visualProposal, sourcePages: routing.diagramPageNumbers };
          } else if (!visualAnalysis) {
            visualAnalysis = await withModelInactivityTimeout(requestAbortController, () => diagramAnalysis.analyze({
              images, pageNumbers: routing.diagramPageNumbers, question: current.question,
              ...(current.subjectTranscription ? { subjectTranscription: current.subjectTranscription } : {}),
              rubric: diagramRubric,
              model: executionSnapshot ? diagramSettings.analysisModel ?? current.visionModel : current.visionModel,
              endpoint: diagramSettings.endpoint,
              apiKey: diagramSettings.apiKey ?? '',
              apiCompatible: diagramSettings.apiCompatible,
              omitReasoningParameter: diagramSettings.omitReasoningParameter,
              signal: requestAbortController.signal,
            }));
          }
        } catch (cause) {
          if (!executionSnapshot || requestAbortController.signal.aborted) throw cause;
          visualAnalysis = {
            diagrams: routing.diagramPageNumbers.map(pageNumber => ({ id: 'page-' + pageNumber, pageNumber,
              diagramType: 'schéma', summary: '', criteria: [], uncertainties: [] })),
            criteria: [], overallUncertainties: [], warnings: ['Le modèle de schéma n’a pas pu terminer l’évaluation.'],
          };
        }
      }
      const mergeVisual = current.correctionMethod === 'decision' && !gradedDiagrams
        ? mergeDecisionScientificDiagramCriteria : mergeScientificDiagramCriteria;
      const visualProposal = mergeVisual(diagramRubric, null, visualAnalysis, gradedDiagrams);
      current = {
        ...current,
        scientificPageClassifications: classifications,
        scientificDiagramAnalysis: visualAnalysis,
        partialCriteria: mergeCriteria(current.partialCriteria, visualProposal.criteria),
        completedCriteria: mergeCriteria(current.partialCriteria, visualProposal.criteria).length,
        phase: 'grading',
        updatedAt: new Date().toISOString(),
      };
      await persist(current);
    }
    while (!isPaused()) {
      const remaining = remainingRubric(current.rubric, current.partialCriteria);
      if (!remaining.criteria.length) break;
      const criterion = remaining.criteria[0];
      // Keep the historical single-criterion queue unless the teacher
      // opted into bounded workers or a shared parent for text.
      const textExecution = jobSettings.textCriteriaExecution;
      const method = current.correctionMethod ?? 'generative';
      const requestCriteria = method === 'decision'
        || (method === 'generative' && textExecution && (textExecution.concurrency > 1 || textExecution.sharedContext))
        ? remaining.criteria : [criterion];
      // Persist the real work item before inference: slow first responses
      // should not leave the teacher staring at a static 0/N counter.
      current = { ...current, activeCriterionId: criterion.id, updatedAt: new Date().toISOString() };
      await persist(current);
      const provider = workspace.createProvider({
        ...jobSettings,
        visionModel: current.visionModel,
        analysisModel: current.analysisModel,
        thinking: current.thinking,
        criterionByCriterion: true,
        correctionMethod: current.correctionMethod ?? 'generative',
        diagnosticStrategy: 'single',
      });
      let progressWrites = Promise.resolve();
      let progressWriteError: unknown = null;
      let markModelActivity: () => void = () => undefined;
      const queueProgress = (patch: Partial<BackgroundCorrectionJob>) => {
        // Inference can settle after an abort/timeout; late callbacks must
        // not overwrite the persisted failure and revive the spinner.
        if (requestAbortController.signal.aborted) return;
        markModelActivity();
        current = { ...current, ...patch, updatedAt: new Date().toISOString() };
        const snapshot = structuredClone(current);
        progressWrites = progressWrites.then(async () => {
          await persist(snapshot);
        }).catch((cause: unknown) => { progressWriteError = cause; });
      };
      let raw: string | null = null;
      let generationError: unknown;
      try {
        raw = await withModelInactivityTimeout(requestAbortController, (markActivity) => {
          markModelActivity = markActivity;
          return provider.generate(
          {
            question: current.question,
            rubric: JSON.stringify({ ...remaining, criteria: requestCriteria }),
            images: current.transcription ? [] : textPageNumbers.map((pageNumber) => current.images[pageNumber - 1]),
            ...(current.transcription ? { transcription: current.transcription } : {}),
            pageNumbers: textPageNumbers,
            totalPageCount: current.images.length,
            ...(!current.transcription && !current.studentIdentity && current.images.length > 0 ? { identifyStudent: true, identityImage: current.images[0] } : {}),
            ...(current.correctionMode === 'separate' ? { subjectImages: current.subjectImages, ...(current.subjectTranscription ? { subjectTranscription: current.subjectTranscription } : {}) } : {}),
            detectTeacherAnnotations: current.detectTeacherAnnotations,
            ...(current.detectTeacherAnnotations ? { teacherAnnotationImages: textPageNumbers.map((pageNumber) => current.originalImages[pageNumber - 1]), teacherAnnotationPageNumbers: textPageNumbers } : {}),
          },
          () => { markActivity(); },
          undefined,
          (text, kind) => {
            if (kind === 'subject') {
              rememberSubject(subjectCacheKey, text);
              queueProgress({ subjectTranscription: text });
            }
            else if (kind === 'identity') {
              try {
                const studentIdentity = JSON.parse(text) as StudentIdentity;
                queueProgress({
                  studentIdentity,
                  label: current.labelManuallyEdited ? current.label : resolveIdentifiedCopyLabel(current.label, studentIdentity, current.images[0]?.fileName),
                });
              } catch { /* Invalid identity metadata never changes the queued copy label. */ }
            } else if (kind !== 'annotations' && kind !== 'warning') queueProgress({ transcription: text, transcriptionPageNumbers: textPageNumbers, phase: 'grading', completedPages: textPageNumbers.length });
          },
          undefined,
          (update) => {
            if (update.status === 'started' || update.status === 'retrying') markModelActivity();
            if (update.status === 'completed' && update.proposal) {
              const partialCriteria = mergeCriteria(current.partialCriteria, [update.proposal]);
              queueProgress({ partialCriteria, completedCriteria: partialCriteria.length, phase: 'grading' });
            }
          },
          undefined,
          (event: GradingProgressEvent) => {
            if (event.type === 'phase') {
              queueProgress({ phase: event.phase });
            }
            if (event.type === 'page' && event.status !== 'started') queueProgress({ completedPages: Math.max(current.completedPages, event.pageIndex) });
          },
          requestAbortController.signal,
          );
        });
      } catch (cause) {
        generationError = cause;
      }
      await progressWrites;
      if (progressWriteError) throw progressWriteError;
      if (generationError) throw generationError;
      if (raw === null) throw new Error('Le modèle n’a retourné aucun résultat pour ce critère.');
      const parsed = parseGradingProposal(raw, { ...remaining, criteria: requestCriteria },
        method === 'generative' ? current.transcription ?? undefined : undefined);
      current = {
        ...current,
        partialCriteria: mergeCriteria(current.partialCriteria, parsed.criteria),
        completedCriteria: mergeCriteria(current.partialCriteria, parsed.criteria).length,
        activeCriterionId: null,
        phase: 'grading',
        updatedAt: new Date().toISOString(),
      };
      await persist(current);
    }
    if (isPaused()) {
      await persist({ ...current, status: 'pending', activeCriterionId: null, updatedAt: new Date().toISOString() });
      return;
    }
    const proposal = createProposal(current.rubric, current.partialCriteria);
    const complete = current.partialCriteria.length === current.rubric.criteria.length
      && current.partialCriteria.every((criterion) => criterion.assessmentStatus !== 'not-evaluated');
    await persist({
      ...current,
      status: complete ? 'ready' : 'needs-review',
      activeCriterionId: null,
      phase: 'complete',
      proposal,
      updatedAt: new Date().toISOString(),
      error: complete ? null : 'Certains critères restent à vérifier.',
    });

  } catch (cause) {
    const cancelled = requestAbortController.signal.aborted && !(cause instanceof ModelUnresponsiveError);
    await persist({
      ...current,
      // An LLM transport/generation failure is not a teacher-review
      // outcome, even when earlier criteria have completed.
      status: current.retryDiagramCriterionId && current.partialCriteria.length ? 'needs-review'
        : cancelled && !current.retryDiagramCriterionId ? 'pending' : 'failed',
      activeCriterionId: null,
      retryDiagramCriterionId: undefined,
      ...(current.partialCriteria.length ? { proposal: createProposal(current.rubric, current.partialCriteria) } : {}),
      updatedAt: new Date().toISOString(),
      error: cancelled ? 'Correction interrompue par l’enseignant. Vous pouvez la reprendre.' : cause instanceof Error ? cause.message : 'La correction en arrière-plan a échoué.'
    });

  }
}
