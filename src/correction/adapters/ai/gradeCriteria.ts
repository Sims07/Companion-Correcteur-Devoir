import { SharedResponsesContextLost, supportsSharedResponsesContext, type SharedResponsesParent } from '../../../shared/domain/sharedResponsesContext.ts';
import { gradingTarget, publishGradingDiagnostic, type GradingCallDiagnostic } from '../../../shared/ports/gradingDiagnostics.ts';
import { scopedCriterionInput } from '../../domain/questionContract.ts';
import { buildIncrementalGradingRepairPrompt } from './prompts/repairPrompts.ts';
import { buildFullGradingPrompt } from './prompts/fullGradingPrompt.ts';
import type { CriterionAnalysisUpdate, DiagnosticModelResult, GradingProvider, GradingRequest, GradingModelSettings } from '../../ports/aiProvider.ts';
import { reconcileIncrementalScore } from '../../domain/incrementalGradingReconciliation.ts';
import { incrementalGenerationTokenLimit, isIncrementalGenerationLimitError } from '../../domain/incrementalGenerationBudget.ts';
import { normalizeGradeScore, sumGradeScores } from '../../../shared/domain/scorePrecision.ts';
import { getRubricSubcriteria, type RubricCriterion } from '../../domain/rubric.ts';
import { criterionLevels, runCriterionWorkers } from '../../../ai-engine/api/execution.ts';
import { buildIncrementalCriterionPrompt, compactCriterionContext } from './gradingPrompts.ts';
import { parseModelJson } from '../../../shared/domain/modelJson.ts';
import { sendLmStudioZoomDiagramTurn, type ZoomConversation } from '../../../shared/adapters/ai/lmStudioDiagramZoom.ts';
import { annotateNetworkRequest } from '../../../shared/ports/networkRequestMetadata.ts';
import { type GenerationEvent } from './generationStream.ts';
import { gradingSchemas } from './gradingSchemas.ts';
import { createGradingStream } from './gradingStream.ts';

import type { createGradingRepair } from './createGradingRepair.ts';

interface GradeCriteriaInput {
  request: GradingRequest;
  sendGradingWithRepair: ReturnType<typeof createGradingRepair>;
  analysisModel: string;
  gradingPrompt: string;
  onChunk: Parameters<GradingProvider['generate']>[1];
  settings: GradingModelSettings;
  endpoint: string;
  signal: AbortSignal | undefined;
  fetchImpl: typeof fetch;
  transcription: string | undefined;
  subjectTranscription: string | undefined;
  criterionSchema: ReturnType<typeof gradingSchemas>['criterionSchema'];
  gradingOutputTokens: number | undefined;
  analysisThink: boolean | string;
  onCriterionUpdate: Parameters<GradingProvider['generate']>[5];
  onProgress: Parameters<GradingProvider['generate']>[7];
  sendStream: ReturnType<typeof createGradingStream>;
  diagnosticTracking: boolean;
  reportValidation: (valid: boolean, cause?: unknown, call?: GradingCallDiagnostic) => void;
  onDiagnosticResult: Parameters<GradingProvider['generate']>[4];
}

export async function gradeCriteria({
  request, sendGradingWithRepair, analysisModel, gradingPrompt, onChunk, settings, endpoint, signal,
  fetchImpl, transcription, subjectTranscription, criterionSchema, gradingOutputTokens, analysisThink,
  onCriterionUpdate, onProgress, sendStream, diagnosticTracking, reportValidation, onDiagnosticResult,
}: GradeCriteriaInput) {
  const parsedRubric = JSON.parse(request.rubric) as { title?: string; criteria?: RubricCriterion[] };
  const criteria = parsedRubric.criteria ?? [];
  // Legacy callers without structured criteria keep the original whole-rubric contract.
  if (criteria.length === 0) {
    return sendGradingWithRepair(analysisModel, gradingPrompt, undefined, onChunk, { kind: 'model', stage: 'analysis' });
  }

  const textExecution = settings.textCriteriaExecution;
  const level = criterionLevels.find(level => level === textExecution?.concurrency) ?? 1;
  const criteriaStartedAt = Date.now();
  const completed: Array<Record<string, unknown> | undefined> = Array(criteria.length).fill(undefined);
  const failed: Array<string | undefined> = Array(criteria.length).fill(undefined);
  const criterionDiagnosticMetrics: Array<Omit<DiagnosticModelResult, 'raw'>> = [];
  let textParent: SharedResponsesParent | undefined;
  let textParentUnavailable = false;
  // A text parent belongs to one run, one model and one private connection.
  // Contracted questions keep their own trimmed answer, never the full copy.
  if (textExecution?.sharedContext && supportsSharedResponsesContext(settings)
    && criteria.some(criterion => !criterion.correctionContract)) {
    const conversation: ZoomConversation = {};
    const deadline = AbortSignal.timeout(120_000);
    try {
      const response = await sendLmStudioZoomDiagramTurn(endpoint, settings.apiKey ?? '', conversation, {
        model: analysisModel, store: true, contextRole: 'parent', onRound: request.onResponsesRound,
        think: false, options: { num_predict: 16 }, omitReasoningParameter: settings.omitReasoningParameter,
        messages: [{ content: compactCriterionContext(gradingPrompt)
          + '\n\nConserve ces données pour la suite. Ne note rien et réponds seulement OK.' }],
      }, [], annotateNetworkRequest({
        signal: signal ? AbortSignal.any([signal, deadline]) : deadline, redirect: 'error', credentials: 'omit',
      }, 'Préparer le contexte mère · Biologie', analysisModel), fetchImpl, () => {}, undefined, false);
      if (!response.ok) throw new Error('Création du contexte mère · HTTP ' + response.status);
      const confirmation = await response.json() as GenerationEvent;
      signal?.throwIfAborted();
      if (confirmation.provider_status !== 'completed' || confirmation.message?.content?.trim() !== 'OK' || !conversation.responseId) {
        throw new Error('Contexte mère non confirmé par le serveur.');
      }
      textParent = { responseId: conversation.responseId, endpoint, model: analysisModel };
    } catch {
      signal?.throwIfAborted();
      textParentUnavailable = true;
    }
  }
  await runCriterionWorkers(criteria.length, level, signal, async (index) => {
    const criterion = criteria[index];
    const baseUpdate: Omit<CriterionAnalysisUpdate, 'status' | 'attempt' | 'proposal' | 'error'> = {
      criterionId: criterion.id,
      index: index + 1,
      total: criteria.length,
    };
    const scoped = scopedCriterionInput(criterion, transcription ?? '', request.question);
    const criterionContext = criterion.correctionContract
      ? buildFullGradingPrompt({ ...request, question: scoped.question, rubric: JSON.stringify({ title: parsedRubric.title, criteria: [criterion] }) }, scoped.transcription, criterion.correctionContract.question ? undefined : subjectTranscription, settings.detailedJustifications)
      : gradingPrompt;
    const criterionWithSubcriteria = { ...criterion, subcriteria: getRubricSubcriteria(criterion) };
    const expectedSubcriteria = getRubricSubcriteria(criterion);
    const currentCriterionSchema = {
      ...criterionSchema,
      required: expectedSubcriteria.length > 0 ? [...criterionSchema.required, 'subcriteria'] : criterionSchema.required,
      properties: {
        ...criterionSchema.properties,
        criterionId: { type: 'string', enum: [criterion.id] },
        points: { type: 'number', minimum: Math.min(0, criterion.maxPoints), maximum: Math.max(0, criterion.maxPoints) },
        ...(expectedSubcriteria.length > 0 ? { subcriteria: {
          type: 'array', minItems: expectedSubcriteria.length, maxItems: expectedSubcriteria.length,
          items: { anyOf: expectedSubcriteria.map((subcriterion) => ({
            type: 'object', additionalProperties: false, required: ['subcriterionId', 'points', 'evidence', 'rationale'], properties: {
              subcriterionId: { type: 'string', enum: [subcriterion.id] },
              points: { type: 'number', minimum: 0, maximum: subcriterion.maxPoints }, evidence: { type: 'string' }, rationale: { type: 'string' },
            },
          })) },
        } } : {}),
      },
    };

    let lastError = 'Échec inconnu.';
    let previousRaw = '';
    let succeeded = false;
    let attempts = 0;
    let callDiagnostic: GradingCallDiagnostic | undefined;
    const target = gradingTarget(request.gradingTarget!.correctionId, 'criterion', index + 1, criteria.length);
    let branchFallback = false;
    const budgetShape = { subcriteria: expectedSubcriteria.length, detailedJustifications: settings.detailedJustifications };
    const budgetFor = (error = '') => gradingOutputTokens ?? incrementalGenerationTokenLimit(analysisThink, error, budgetShape);
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      signal?.throwIfAborted();
      attempts = attempt;
      callDiagnostic = undefined;
      onCriterionUpdate?.({ ...baseUpdate, status: attempt === 1 ? 'started' : 'retrying', attempt });
      onProgress?.({ type: 'criterion', criterionIndex: index + 1, criterionTotal: criteria.length, status: attempt === 1 ? 'started' : 'retrying' });
      try {
        const parent = criterion.correctionContract || branchFallback || textParentUnavailable ? undefined : textParent;
        const criterionPrompt = buildIncrementalCriterionPrompt(criterionContext, criterionWithSubcriteria, settings.detailedJustifications, Boolean(parent));
        const generationLimitRetry = attempt > 1 && isIncrementalGenerationLimitError(lastError);
        const raw = await sendStream(
          analysisModel,
          attempt === 1 || generationLimitRetry || branchFallback ? criterionPrompt : buildIncrementalGradingRepairPrompt(criterionPrompt, previousRaw, lastError),
          undefined,
          onChunk,
          currentCriterionSchema,
          analysisThink,
          { kind: 'model', stage: 'analysis', target, attempt, textParent: parent,
            onCallDiagnostic: call => { callDiagnostic = call; },
            onMetrics: metrics => { criterionDiagnosticMetrics.push(metrics); },
            promptId: attempt === 1 || generationLimitRetry || branchFallback ? 'grading.incremental' : 'grading.incremental-repair',
            generationTokenLimit: budgetFor(attempt > 1 ? lastError : ''),
            generationRetry: generationLimitRetry,
            deferResult: diagnosticTracking,
            intent: `Analyser le critère ${criterion.title}${(textParentUnavailable || branchFallback) && !criterion.correctionContract ? ' · sans contexte mère' : ''}`,
            context: `critère ${index + 1}/${criteria.length} · ${request.images?.map((image) => image.fileName).filter(Boolean).join(', ') || 'copie'}` },
        );
        previousRaw = raw;
        let parsed: unknown;
        try { parsed = parseModelJson(raw); }
        catch (cause) { throw new Error(cause instanceof Error ? cause.message : 'Réponse JSON invalide ou tronquée pour ce critère.'); }
        const candidate = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
        const candidateId = candidate?.criterionId ?? candidate?.idCritere;
        const candidatePoints = candidate?.points ?? candidate?.note;
        if (!candidate || candidateId !== criterion.id || typeof candidatePoints !== 'number') {
          throw new Error('La réponse JSON ne contient pas une proposition valide pour le critère demandé.');
        }
        const reconciled = reconcileIncrementalScore(criterion, candidate);
        const { points, subcriteria: subcriteriaProposal } = reconciled;
        const parentEvidence = typeof (candidate.evidence ?? candidate.preuve) === 'string'
          ? String(candidate.evidence ?? candidate.preuve).trim() : '';
        // The parent score is the sum of already validated subcriteria.
        const evidence = parentEvidence || reconciled.creditedEvidence;
        if (!evidence) throw new Error('Preuve manquante pour le critère : impossible de justifier une note sans preuve.');
        const rawConfidence = candidate.confidence ?? candidate.confiance;
        const confidence: 'low' | 'medium' | 'high' = rawConfidence === 'high' || rawConfidence === 'medium' || rawConfidence === 'low'
          ? rawConfidence : 'low';
        const proposal = {
          criterionId: criterion.id,
          points: normalizeGradeScore(points),
          confidence: reconciled.adjusted ? 'low' as const : confidence,
          rationale: [typeof (candidate.rationale ?? candidate.justification) === 'string' ? String(candidate.rationale ?? candidate.justification).trim() : '', ...(reconciled.adjusted ? ['Total et/ou notes négatives hors barème réconciliés avec les sous-critères définis par l’enseignant.'] : [])].filter(Boolean).join(' '),
          evidence,
          ...(subcriteriaProposal ? { subcriteria: subcriteriaProposal } : {}),
          ...(typeof (candidate.annotationSuggestion ?? candidate.commentaire) === 'string' && String(candidate.annotationSuggestion ?? candidate.commentaire).trim() ? { annotationSuggestion: String(candidate.annotationSuggestion ?? candidate.commentaire).trim() } : {}),
          ...(typeof candidate.pageNumber === 'number' && Number.isInteger(candidate.pageNumber) && candidate.pageNumber >= 1 ? { pageNumber: candidate.pageNumber } : {}),
          ...(typeof candidate.questionForTeacher === 'string' && candidate.questionForTeacher.trim() ? { questionForTeacher: candidate.questionForTeacher.trim() } : {}),
        };
        completed[index] = proposal;
        if (callDiagnostic) reportValidation(true, undefined, callDiagnostic);
        onCriterionUpdate?.({ ...baseUpdate, status: 'completed', attempt, proposal });
        onProgress?.({ type: 'criterion', criterionIndex: index + 1, criterionTotal: criteria.length, status: 'completed' });
        succeeded = true;
        break;
      } catch (cause) {
        if (callDiagnostic) reportValidation(false, cause, callDiagnostic);
        signal?.throwIfAborted();
        lastError = cause instanceof Error ? cause.message : 'Échec de l’analyse du critère.';
        if (cause instanceof SharedResponsesContextLost && attempt === 1 && textExecution?.sharedContext) {
          branchFallback = textParentUnavailable = true;
          continue;
        }
        const retryable = /Preuve manquante|JSON invalide|JSON tronquée|réponse JSON|proposition valide|en dehors du barème|limite de génération|done_reason=length|réponse vide|tronqué|incomplet|somme des sous-critères|sous-critère manquant|évaluation invalide pour le sous-critère|preuve manquante pour le sous-critère|ne contient pas tous les sous-critères/i.test(lastError);
        if (attempt === 1 && retryable && (!isIncrementalGenerationLimitError(lastError) || budgetFor(lastError) > budgetFor())) continue;
        break;
      }
    }
    publishGradingDiagnostic({ type: 'result', target, attempts,
      result: signal?.aborted ? 'cancelled' : succeeded ? 'validated' : 'failed' });
    if (!succeeded) {
      failed[index] = isIncrementalGenerationLimitError(lastError)
        ? `${criterion.title} : limite de génération atteinte` : criterion.title;
      onCriterionUpdate?.({ ...baseUpdate, status: 'failed', attempt: attempts, error: lastError });
      onProgress?.({ type: 'criterion', criterionIndex: index + 1, criterionTotal: criteria.length, status: 'failed' });
    }
  });

  const failures = failed.filter(Boolean);
  if (failures.length > 0) {
    throw new Error(`Analyse incomplète : ${failures.length} critère(s) restent à vérifier (${failures.join(', ')}). Les autres propositions ont été conservées.`);
  }
  const successful = completed.filter((item): item is Record<string, unknown> => item !== undefined);
  const fullProposal = {
    summary: 'Proposition de correction progressive ; vérification enseignante requise.',
    criteria: successful,
    questionsForTeacher: successful.flatMap((item) => typeof item.questionForTeacher === 'string' ? [item.questionForTeacher] : []),
    finalScore: sumGradeScores(successful.map((item) => Number(item.points))),
  };
  const fullProposalRaw = JSON.stringify(fullProposal);
  if (diagnosticTracking && criterionDiagnosticMetrics.length > 0) {
    const sumMetric = (key: 'promptTokens' | 'generatedTokens' | 'totalTokens' | 'promptEvaluationMs' | 'generationMs' | 'loadMs') => {
      const values = criterionDiagnosticMetrics.map((item) => item[key]).filter((value): value is number => value !== undefined);
      return values.length ? values.reduce((sum, value) => sum + value, 0) : undefined;
    };
    const firstMetric = criterionDiagnosticMetrics[0];
    const generationMs = sumMetric('generationMs');
    const generatedTokens = sumMetric('generatedTokens');
    onDiagnosticResult?.({
      ...firstMetric,
      requestPrompt: `Analyse ${level > 1 ? 'en parallèle (×' + level + ' max.)' : 'séquentielle'} : ${criterionDiagnosticMetrics.length} appel(s), un par critère du barème.`,
      elapsedMs: level > 1 ? Date.now() - criteriaStartedAt : criterionDiagnosticMetrics.reduce((sum, item) => sum + item.elapsedMs, 0),
      promptTokens: sumMetric('promptTokens'),
      generatedTokens,
      totalTokens: sumMetric('totalTokens'),
      promptEvaluationMs: sumMetric('promptEvaluationMs'),
      generationMs,
      loadMs: sumMetric('loadMs'),
      tokensPerSecond: generationMs && generatedTokens !== undefined ? generatedTokens / (generationMs / 1000) : undefined,
      doneReason: criterionDiagnosticMetrics.some((item) => item.doneReason === 'length') ? 'length' : firstMetric.doneReason,
      thinkingPresent: criterionDiagnosticMetrics.some((item) => item.thinkingPresent),
      generationTokenLimit: Math.max(...criterionDiagnosticMetrics.map((item) => item.generationTokenLimit ?? 0)),
      requestCount: criterionDiagnosticMetrics.length,
      raw: fullProposalRaw,
    });
  }
  return fullProposalRaw;
}
