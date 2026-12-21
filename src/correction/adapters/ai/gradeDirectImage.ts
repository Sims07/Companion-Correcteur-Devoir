import { GradingResponseFailure } from '../../../shared/domain/gradingDiagnostics.ts';
import { SharedResponsesContextLost } from '../../../shared/domain/sharedResponsesContext.ts';
import { createDiagramFactReview } from './diagramFactReview.ts';
import { type GradingCallDiagnostic } from '../../../shared/ports/gradingDiagnostics.ts';
import { arrowContext } from '../../../shared/adapters/image/arrowContext.ts';
import { buildDirectDiagramPrompt, buildDirectDiagramPointRepairPrompt, buildDirectDiagramPointsRepairPrompt, directDiagramPrefix } from './prompts/directDiagramPrompt.ts';
import { holdUncertainGlobalDiagramGrade, directDiagramSchema, parseDirectDiagramOutput, findInvalidDiagramPoints, directDiagramPointRepairSchema, directDiagramPointsRepairSchema, applyDirectDiagramPointRepair, applyDirectDiagramPointsRepair, diagramInvalidPointMarkers, directDiagramGenerationTokenLimit } from './directDiagramOutput.ts';
import type { GradingProvider, GradingRequest, ImageInput, GradingModelSettings } from '../../ports/aiProvider.ts';
import { getRubricSubcriteria } from '../../domain/rubric.ts';
import { gradingSchemas } from './gradingSchemas.ts';
import { createGradingStream } from './gradingStream.ts';

import type { createGradingRepair } from './createGradingRepair.ts';

interface GradeDirectImageInput {
  sharedParent: GradingRequest['sharedDiagramParent'];
  request: GradingRequest;
  signal: AbortSignal | undefined;
  onStage: Parameters<GradingProvider['generate']>[2];
  onProgress: Parameters<GradingProvider['generate']>[7];
  rubricCriteriaForSchema: ReturnType<typeof gradingSchemas>['rubricCriteriaForSchema'];
  analysisThink: boolean | string;
  gradingOutputTokens: number | undefined;
  sendStream: ReturnType<typeof createGradingStream>;
  analysisModel: string;
  stablePrefix: ReturnType<typeof directDiagramPrefix> | undefined;
  settings: GradingModelSettings;
  providerImage: (image: ImageInput) => string;
  onChunk: Parameters<GradingProvider['generate']>[1];
  validateGrading: <T>(validate: () => T) => T;
  inspection: { readonly unverified: boolean; readonly call?: GradingCallDiagnostic };
  sendGradingWithRepair: ReturnType<typeof createGradingRepair>;
  buildPrompt: () => string;
}

export async function gradeDirectImage({
  sharedParent, request, signal, onStage, onProgress, rubricCriteriaForSchema, analysisThink,
  gradingOutputTokens, sendStream, analysisModel, stablePrefix, settings, providerImage, onChunk,
  validateGrading, inspection, sendGradingWithRepair, buildPrompt,
}: GradeDirectImageInput) {
  const hints = sharedParent ? '' : await (request.diagramImageHints?.() ?? arrowContext(request.images ?? [], request.pageNumbers, signal));
  // Experimental scientific-diagram route. No OCR, no implicit switch
  // to another model. A single full-rubric request may be retried once
  // for invalid JSON, just as in the classic grading path.
  onStage?.('grading');
  onProgress?.({ type: 'phase', phase: 'grading' });
  if (rubricCriteriaForSchema.length) {
    const schema = directDiagramSchema(rubricCriteriaForSchema);
    const hasFacts = rubricCriteriaForSchema.some(c => getRubricSubcriteria(c).some(sub => sub.diagramFacts?.length));
    let repairReason: string | undefined;
    const directThinking = analysisThink;
    let directGenerationBudget = gradingOutputTokens ?? directDiagramGenerationTokenLimit(rubricCriteriaForSchema, Boolean(directThinking));
    // Leave enough room for the image/rubric prompt AND the longer JSON
    // response; increasing num_predict alone could exhaust num_ctx.
    // This applies only to direct scientific grading, not OCR.
    let retryingLength = false;
    let pointRepair: {
      originalRaw: string;
      issues: NonNullable<ReturnType<typeof findInvalidDiagramPoints>>;
    } | null = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const directContextBudget = Math.max(8_192, directGenerationBudget + 5_120);
      let doneReason: string | undefined;
      // Only invalid leaves can change; accepted point decisions remain immutable.
      const targeted = attempt === 1 ? pointRepair : null;
      const onlyOne = targeted?.issues.length === 1;
      const raw = await sendStream(analysisModel,
        (stablePrefix && hints ? hints.trimStart() + '\n\n' : '') + (targeted
          ? onlyOne
            ? buildDirectDiagramPointRepairPrompt(request, targeted.issues[0]!, Boolean(stablePrefix))
            : buildDirectDiagramPointsRepairPrompt(request, targeted.issues, Boolean(stablePrefix))
          : buildDirectDiagramPrompt(request, repairReason, rubricCriteriaForSchema, Boolean(stablePrefix), settings.detailedJustifications)) + (stablePrefix ? '' : hints),
        (request.images ?? []).map(providerImage), onChunk,
        targeted
          ? onlyOne
            ? directDiagramPointRepairSchema(targeted.issues[0]!.maximum)
            : directDiagramPointsRepairSchema(targeted.issues)
          : schema,
        directThinking,
        { kind: 'model', stage: 'analysis',
          contextTokenLimit: directContextBudget,
          generationTokenLimit: directGenerationBudget,
          promptId: stablePrefix
            ? targeted || repairReason ? 'diagram.direct-stable-prefix-repair' : hasFacts ? 'diagram.fact-stable-prefix-grading' : 'diagram.direct-stable-prefix-grading'
            : hasFacts ? 'diagram.fact-grading' : attempt === 0 || retryingLength ? 'diagram.direct-grading' : 'diagram.direct-repair',
          generationRetry: retryingLength,
          repairDiagramOutput: targeted ? 'points' : attempt > 0 ? 'full' : undefined,
          allowTruncated: true, onDoneReason: reason => { doneReason = reason; },
          intent: retryingLength ? 'Reprendre la correction du schéma avec une limite de sortie accrue' : attempt === 0 ? 'Évaluer les attendus du schéma' : 'Réparer uniquement les notes invalides du schéma' });
      // Restart from the original images and rubric. Never score truncated JSON.
      if (doneReason === 'length') {
        if (attempt === 0 && !gradingOutputTokens && request.retryDiagramGenerationLimit && !signal?.aborted) {
          directGenerationBudget *= 2;
          retryingLength = true;
          continue;
        }
        throw new GradingResponseFailure('generation', `Limite de génération atteinte pour le schéma (done_reason=length, num_predict=${directGenerationBudget}, num_ctx=${directContextBudget}) [diagram-output:generation-limit]. Aucune note n’a été attribuée : désactivez Think ou essayez un modèle qui produit des justifications plus concises.`);
      }
      try {
        const validated = validateGrading(() => {
          const parsed = targeted
            ? onlyOne
              ? applyDirectDiagramPointRepair(targeted.originalRaw, raw, targeted.issues[0]!, rubricCriteriaForSchema)
              : applyDirectDiagramPointsRepair(targeted.originalRaw, raw, targeted.issues, rubricCriteriaForSchema)
            : parseDirectDiagramOutput(raw, rubricCriteriaForSchema);
          return inspection.unverified ? holdUncertainGlobalDiagramGrade(parsed, rubricCriteriaForSchema) : parsed;
        });
        if (hasFacts && !targeted && request.reviewDiagramFacts !== false) {
          const review = createDiagramFactReview(raw, rubricCriteriaForSchema);
          if (review) try {
            const checked = await sendStream(analysisModel, review.prompt,
              (request.images ?? []).map(providerImage), undefined, review.schema, directThinking,
              { kind: 'model', stage: 'analysis', promptId: 'diagram.fact-review', intent: 'Vérifier les attendus élémentaires incertains' });
            signal?.throwIfAborted();
            return validateGrading(() => {
              const reviewed = parseDirectDiagramOutput(review.apply(checked), rubricCriteriaForSchema);
              return inspection.unverified ? holdUncertainGlobalDiagramGrade(reviewed, rubricCriteriaForSchema) : reviewed;
            });
          } catch (cause) {
            signal?.throwIfAborted();
            if (cause instanceof SharedResponsesContextLost) throw cause;
          }
        }
        return validated;
      } catch (cause) {
        if (signal?.aborted || cause instanceof SharedResponsesContextLost) throw cause;
        const reason = cause instanceof Error ? cause.message : 'Sortie schéma invalide.';
        if (inspection.call?.failure === 'engine') throw new GradingResponseFailure('engine', reason, cause);
        if (attempt === 1) {
          const markers = pointRepair ? diagramInvalidPointMarkers(pointRepair.issues) : '';
          throw new GradingResponseFailure(inspection.call?.failure ?? 'structure',
            `Évaluation du schéma inexploitable après la seconde tentative : ${reason}${markers ? ' ' + markers : ''}`, cause);
        }
        repairReason = reason;
        if (!hasFacts && reason.includes('[diagram-output:invalid-points]')) {
          const issues = findInvalidDiagramPoints(raw, rubricCriteriaForSchema);
          if (issues) pointRepair = { originalRaw: raw, issues };
        }
      }
    }
  }
  return sendGradingWithRepair(analysisModel, buildPrompt() + hints, (request.images ?? []).map(providerImage), onChunk,
    { kind: 'model', stage: 'analysis', intent: 'Noter le schéma directement depuis ses images' });
}
