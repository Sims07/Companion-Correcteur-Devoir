import type { GradingRequest } from '../../ports/aiProvider.ts';
import { getRubricSubcriteria, type RubricCriterion } from '../../domain/rubric.ts';

export function gradingSchemas(request: Pick<GradingRequest, 'rubric'>) {
  const rubricCriterionIds = (() => {
    try {
      const parsed = JSON.parse(request.rubric) as { criteria?: Array<{ id?: unknown }> };
      return (parsed.criteria ?? []).flatMap((criterion) => typeof criterion.id === 'string' ? [criterion.id] : []);
    } catch { return []; }
  })();
  const rubricCriteriaForSchema: RubricCriterion[] = (() => {
    try {
      const parsed = JSON.parse(request.rubric) as { criteria?: unknown[] };
      return (parsed.criteria ?? []).filter((criterion): criterion is RubricCriterion =>
        typeof criterion === 'object' && criterion !== null &&
        'id' in criterion && typeof criterion.id === 'string' &&
        'maxPoints' in criterion && typeof criterion.maxPoints === 'number',
      );
    } catch { return []; }
  })();
  const identitySchema = {
    type: 'object', additionalProperties: false,
    required: ['firstName', 'lastName', 'studentNumber', 'confidence'],
    properties: { firstName: { type: ['string', 'null'] }, lastName: { type: ['string', 'null'] }, studentNumber: { type: ['string', 'null'] }, confidence: { type: 'string', enum: ['low', 'medium', 'high'] } },
  };
  const annotationSchema = {
    type: 'object', additionalProperties: false,
    required: ['studentTranscription', 'annotations'],
    properties: {
      studentTranscription: { type: 'string' },
      annotations: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['text', 'kind', 'color', 'location', 'confidence'], properties: {
        text: { type: 'string' }, kind: { type: 'string', enum: ['comment', 'correction', 'score', 'mark', 'unknown'] },
        color: { type: 'string' }, location: { type: 'string' }, confidence: { type: 'string', enum: ['low', 'medium', 'high'] }, points: { type: ['number', 'null'] },
      } } },
    },
  };
  const criterionSchema = {
    type: 'object', additionalProperties: false,
    required: ['criterionId', 'points', 'rationale', 'evidence', 'confidence', 'annotationSuggestion'],
    properties: {
      criterionId: { type: 'string', ...(rubricCriterionIds.length ? { enum: rubricCriterionIds } : {}) }, points: { type: 'number' },
      rationale: { type: 'string' }, evidence: { type: 'string' }, confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
      annotationSuggestion: { type: 'string' }, pageNumber: { type: ['integer', 'null'], minimum: 1 }, questionForTeacher: { type: 'string' },
      subcriteria: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['subcriterionId', 'points', 'evidence', 'rationale'], properties: { subcriterionId: { type: 'string' }, points: { type: 'number', minimum: 0 }, evidence: { type: 'string' }, rationale: { type: 'string' } } } },
    },
  };
  const completeCriterionSchemas = rubricCriteriaForSchema.map((criterion) => {
    const subcriteria = getRubricSubcriteria(criterion);
    return {
      ...criterionSchema,
      required: subcriteria.length > 0 ? [...criterionSchema.required, 'subcriteria'] : criterionSchema.required,
      properties: {
        ...criterionSchema.properties,
        criterionId: { type: 'string', enum: [criterion.id] },
        points: { type: 'number', minimum: 0, maximum: criterion.maxPoints },
        ...(subcriteria.length > 0 ? {
          subcriteria: {
            type: 'array',
            minItems: subcriteria.length,
            maxItems: subcriteria.length,
            items: {
              anyOf: subcriteria.map((subcriterion) => ({
                type: 'object',
                additionalProperties: false,
                required: ['subcriterionId', 'points', 'evidence', 'rationale'],
                properties: {
                  subcriterionId: { type: 'string', enum: [subcriterion.id] },
                  points: { type: 'number', minimum: 0, maximum: subcriterion.maxPoints },
                  evidence: { type: 'string' }, rationale: { type: 'string' },
                },
              })),
            },
          },
        } : {}),
      },
    };
  });
  const gradingSchema = {
    type: 'object', additionalProperties: false,
    required: ['summary', 'criteria', 'questionsForTeacher', 'finalScore'],
    properties: {
      summary: { type: 'string' },
      criteria: {
        type: 'array',
        ...(rubricCriterionIds.length ? { minItems: rubricCriterionIds.length, maxItems: rubricCriterionIds.length } : {}),
        ...(completeCriterionSchemas.length > 0 ? { items: { anyOf: completeCriterionSchemas } } : { items: criterionSchema }),
      },
      questionsForTeacher: { type: 'array', items: { type: 'string' } },
      finalScore: { type: 'number' },
    },
  };
  return { rubricCriterionIds, rubricCriteriaForSchema, identitySchema, annotationSchema, criterionSchema, gradingSchema };
}
