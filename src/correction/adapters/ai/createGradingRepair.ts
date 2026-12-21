import { buildGradingRepairPrompt } from './prompts/repairPrompts.ts';
import { parseGradingProposal } from '../../domain/grading.ts';
import { parseModelJson } from '../../../shared/domain/modelJson.ts';
import { gradingSchemas } from './gradingSchemas.ts';
import { createGradingStream } from './gradingStream.ts';

interface CreateGradingRepairInput {
  sendStream: ReturnType<typeof createGradingStream>;
  rubricCriteriaForSchema: ReturnType<typeof gradingSchemas>['rubricCriteriaForSchema'];
  rubricCriterionIds: ReturnType<typeof gradingSchemas>['rubricCriterionIds'];
  gradingSchema: ReturnType<typeof gradingSchemas>['gradingSchema'];
  analysisThink: boolean | string;
  validateGrading: <T>(validate: () => T) => T;
}

export function createGradingRepair({
  sendStream, rubricCriteriaForSchema, rubricCriterionIds, gradingSchema, analysisThink,
  validateGrading,
}: CreateGradingRepairInput) {
  return async function sendGradingWithRepair(
    model: string,
    prompt: string,
    images: string[] | undefined,
    streamChunk: ((chunk: string) => void) | undefined,
    tracking: NonNullable<Parameters<typeof sendStream>[6]>,
  ): Promise<string> {
    const validateObject = (raw: string) => {
      const parsed = parseModelJson(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('La réponse de correction doit être un objet JSON.');
      // Syntactically valid but incomplete JSON (missing rubric IDs, evidence or
      // subcriteria) must also trigger the one targeted repair.
      if (rubricCriteriaForSchema.length > 0 && rubricCriteriaForSchema.length === rubricCriterionIds.length) {
        parseGradingProposal(raw, { title: 'Barème courant', criteria: rubricCriteriaForSchema });
      }
    };
    let doneReason: string | undefined;
    const trackCompletion = { ...tracking, allowTruncated: true, onDoneReason: (reason: string) => { doneReason = reason; } };
    const validateCompletedObject = (raw: string) => {
      if (doneReason === 'length') throw new Error('Limite de génération atteinte avant la fin de la correction.');
      validateObject(raw);
    };
    const raw = await sendStream(model, prompt, images, streamChunk, gradingSchema, analysisThink, { ...trackCompletion, promptId: 'grading.full' });
    try { validateGrading(() => validateCompletedObject(raw)); return raw; }
    catch (cause) {
      const reason = cause instanceof Error ? cause.message : 'JSON invalide';
      const repairPrompt = buildGradingRepairPrompt(prompt, raw, reason);
      doneReason = undefined;
      const repaired = await sendStream(model, repairPrompt, images, streamChunk, gradingSchema, analysisThink, { ...trackCompletion, promptId: 'grading.full-repair', intent: 'Réparer la réponse de correction' });
      try { validateGrading(() => validateCompletedObject(repaired)); return repaired; }
      catch (secondCause) {
        throw new Error('Réponse tronquée ou JSON invalide après une tentative de réparation : ' + (secondCause instanceof Error ? secondCause.message : 'format inexploitable'));
      }
    }
  };
}
