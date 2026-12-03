import { describe, it, expect } from 'vitest';
import { recordedProfile } from '../../../src/evaluation/domain/radarExecution.ts';
import { biologyPromotion, diagramPromotion, promotionIssue } from '../../../src/evaluation/domain/radarPromotion.ts';
import { promotionCompatibility } from '../../../src/ai-engine/api/promotion.ts';
import type { ModelEvaluationRecord } from '../../../src/evaluation/domain/modelEvaluation.ts';
import type { TimelinePoint } from '../../../src/evaluation/domain/radarTimeline.ts';
import type { BiologyRadarObservation } from '../../../src/evaluation/domain/biologyTeacherRadar.ts';

const config = {id:'p',name:'P',analysisModel:'llm',visionModel:'ocr',apiCompatible:false,endpoint:'http://private.local',
  apiKey:'private-token',thinking:false,criterionByCriterion:true,correctionMethod:'generative' as const,analysisTemperature:0.15};
const row: BiologyRadarObservation = {id:'r',campaignId:'c',recordedAt:'2026-12-01',caseId:'A',profileId:'p',profile:'P',
  model:'llm',method:'generative',provider:'ollama',protocol:'standard',status:'success',score:9,referenceScore:10,decisions:[]};
const point: TimelinePoint = {id:'c|standard|ollama::generative::llm',date:row.recordedAt,model:'llm',
  label:'Standard',prompts:[],score:90,axes:{accuracy:90}};
describe('Radar promotion evidence', () => {
  it('recovers the unique applied historical record and refuses ambiguous or absent matches', () => {
    const record = {completedAt:row.recordedAt,campaignId:'c',configurations:[config],
      results:[{profileId:'p',status:'success'}]} as ModelEvaluationRecord;
    expect(biologyPromotion(point,[row],[record]).profile).toMatchObject({validatedWorkload:'standard',parameters:{temperature:.15}});
    for (const records of [[],[record,record],[{...record,campaignId:'another'}]]) {
      expect(promotionIssue(biologyPromotion(point,[row],records))).toMatch(/insuffisantes/);
    }
  });
  it('carries hybrid role, actual transport, scheduling, zoom budgets and model defaults without credentials', () => {
    const p = recordedProfile({...config,apiCompatible:true,endpoint:'https://private.local/v1/responses',parallelLevel:8,
      inspectionConcurrency:2,smartZoomCopyBudget:6,smartZoomRejections:2,callScheduling:'synchronized-waves',
      sharedResponsesCorrection:true},'direct-image-decision-hybrid-zoom')!;
    expect(p).toMatchObject({strategy:'hybrid-choice',fallback:'generate-on-abstention',concurrency:8,granularity:'subcriterion',
      validatedWorkload:'diagram',validatedTransport:'lmstudio-responses',scheduling:'synchronized-waves',roles:{decision:{model:'llm'}},
      parameters:{sharedContext:true,smartZoomCopyBudget:6,inspectionConcurrency:2,smartZoomRejections:2}});
    expect(JSON.stringify(p)).not.toMatch(/private|endpoint|apiKey/);
    expect(promotionCompatibility(p)).toBeUndefined();
    expect(promotionCompatibility({...p,parameters:{...p.parameters,apiKey:'sensitive'}} as typeof p)).toBeTruthy();
    expect(promotionCompatibility({...p,validatedTransport:'ollama'})).toBeTruthy();
  });
  it('keeps graph methods and incomplete biological evidence out of Correction', () => {
    expect(promotionIssue(diagramPromotion({...point,scienceMethod:'graph-first-v2'},[]))).toMatch(/Incompatible/);
    expect(recordedProfile({...config,criterionByCriterion:undefined})).toBeUndefined();
    expect(recordedProfile({...config,thinkingLevel:'experimental'})).toBeUndefined();
  });
});
