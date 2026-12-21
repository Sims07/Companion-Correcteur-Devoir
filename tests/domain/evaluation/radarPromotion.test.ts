import { describe, it, expect } from 'vitest';
import { recordedProfile } from '../../../src/evaluation/domain/radarExecution.ts';
import { biologyPromotion, diagramPromotion, promotionIssue } from '../../../src/evaluation/domain/radarPromotion.ts';
import { promotionCompatibility } from '../../../src/ai-engine/api/promotion.ts';
import type { ModelEvaluationRecord } from '../../../src/evaluation/domain/modelEvaluation.ts';
import type { TimelinePoint } from '../../../src/evaluation/domain/radarTimeline.ts';
import type { BiologyRadarObservation } from '../../../src/evaluation/domain/biologyTeacherRadar.ts';

const config = {id:'p',name:'P',analysisModel:'llm',visionModel:'ocr',apiCompatible:true,endpoint:'http://private.local',
  apiKey:'private-token',thinking:false,criterionByCriterion:true,correctionMethod:'generative' as const,analysisTemperature:0.15};
const row: BiologyRadarObservation = {id:'r',campaignId:'c',recordedAt:'2026-12-01',caseId:'A',profileId:'p',profile:'P',
  model:'llm',method:'generative',provider:'openai-compatible',protocol:'standard',status:'success',score:9,referenceScore:10,decisions:[]};
const point: TimelinePoint = {id:'c|standard|openai-compatible::generative::llm',date:row.recordedAt,model:'llm',
  label:'Standard',prompts:[],score:90,axes:{accuracy:90}};
describe('Radar promotion evidence', () => {
  it('recovers the unique applied historical record and refuses ambiguous or absent matches', () => {
    const record = {completedAt:row.recordedAt,campaignId:'c',configurations:[{...config,omitReasoningParameter:false}],
      results:[{profileId:'p',status:'success'}]} as ModelEvaluationRecord;
    expect(biologyPromotion(point,[row],[record]).profile).toMatchObject({validatedWorkload:'standard',parameters:{temperature:.15}});
    for (const records of [[],[record,record],[{...record,campaignId:'another'}]]) {
      expect(promotionIssue(biologyPromotion(point,[row],records))).toMatch(/non vérifiables/);
    }
  });
  it('carries hybrid role, actual transport, scheduling, zoom budgets and model defaults without credentials', () => {
    expect(recordedProfile({...config,apiCompatible:false})).toBeUndefined();
    const p = recordedProfile({...config,apiCompatible:true,endpoint:'https://private.local/v1/responses',parallelLevel:8,
      inspectionConcurrency:2,smartZoomCopyBudget:6,smartZoomRejections:2,callScheduling:'synchronized-waves',
      sharedResponsesCorrection:true},'direct-image-decision-hybrid-zoom')!;
    expect(p).toMatchObject({strategy:'hybrid-choice',fallback:'generate-on-abstention',concurrency:8,granularity:'subcriterion',
      validatedWorkload:'diagram',validatedTransport:'lmstudio-responses',scheduling:'synchronized-waves',roles:{decision:{model:'llm'}},
      parameters:{sharedContext:true,smartZoomCopyBudget:6,inspectionConcurrency:2,smartZoomRejections:2}});
    expect(JSON.stringify(p)).not.toMatch(/private|endpoint|apiKey/);
    expect(promotionCompatibility(p)).toBeUndefined();
    expect(promotionCompatibility({...p,parameters:{...p.parameters,apiKey:'sensitive'}} as typeof p)).toBeTruthy();
    expect(promotionCompatibility({...p,validatedTransport:'openai'})).toBeTruthy();
  });
  it('keeps graph methods and incomplete biological evidence out of Correction', () => {
    expect(promotionIssue(diagramPromotion({...point,scienceMethod:'graph-first-v2'},[]))).toMatch(/Incompatible/);
    expect(recordedProfile({...config,criterionByCriterion:undefined})).toBeUndefined();
    expect(recordedProfile({...config,thinkingLevel:'experimental'})).toBeUndefined();
  });
});

it('recovers a historical diagram only with matching scope, recorded execution and configuration fingerprint', async () => {
  const { recoverRadarEvidence } = await import('../../../src/evaluation/application/recoverRadarEvidence.ts');
  const { radarExecutionFingerprint } = await import('../../../src/evaluation/domain/radarCampaignResume.ts');
  const { defaultAiModelConfiguration } = await import('../../../src/shared/domain/aiModelProfiles.ts');
  const configuration = {...defaultAiModelConfiguration,analysisModel:'llm',analysisTemperature:0.15};
  const profile = {id:'p',name:'P',configuration,mode:'single' as const,updatedAt:''};
  const scope = {protocol:'reference' as const,methodSelection:'parallel-no-zoom',plannedRepetitions:1,caseIds:['A']};
  const hash = await radarExecutionFingerprint({configuration,protocol:scope.protocol,method:scope.methodSelection,
    plannedRepetitions:1,caseIds:['A'],rubric:{},protocolId:'protocol'});
  const run = {profileId:'p',model:'llm',method:'parallel-no-zoom',thinkingRequested:false,thinkingSetting:false,
    execution:{concurrency:4,granularity:'subcriterion'},benchmarkSettings:{temperature:.15,transport:'lmstudio-responses',thinking:false,zoom:false,
      topK:null,topP:null,contextLength:null}};
  const entry = {protocol:'reference',report:{format:'companion-scientific-diagram-fixture-report',plannedRepetitions:1,
    protocolId:'protocol',rubric:{},resumeScope:scope,resumeFingerprints:{'p::parallel-no-zoom':hash},cases:[{experiments:[run]}]}} as unknown as import('../../../src/evaluation/domain/diagramLabHistory.ts').DiagramLabArchiveEntry;
  const result = await recoverRadarEvidence([entry],profile);
  expect(result[0]?.report).toMatchObject({cases:[{experiments:[{radarProfile:{validatedWorkload:'diagram',concurrency:4,
    parameters:{temperature:.15,independentDiagramContext:true}}}]}]});
  expect((await recoverRadarEvidence([entry],{...profile,configuration:{...configuration,analysisTemperature:0.8}}))[0])
    .toMatchObject({ promotionEvidenceIssue: expect.stringMatching(/empreinte/), report: entry.report });
  expect(run).not.toHaveProperty('radarProfile');
});

it('accepts a measured LM Studio quantization ID without admitting connection strings', () => {
  const name = 'qwen/qwen3.8-27b@4bit';
  const p = recordedProfile({ ...config, analysisModel: name, apiCompatible: true,
    endpoint: 'https://mini.local/v1/responses', omitReasoningParameter: false })!;
  expect(promotionCompatibility(p)).toBeUndefined();
  for (const model of ['https://user:token@host/qwen@4bit', 'user@host', 'qwen@4bit?token=key', 'qwen@4bit\n']) {
    expect(promotionCompatibility({ ...p, roles: { generation: { connectionId: 'primary', model } } })).toBeDefined();
  }
});

it('recovers missing reasoning metadata from the matching historical calls, not the current editor', () => {
  const biology = { ...row, model: 'qwen/qwen3.8-27b@4bit', provider: 'openai-compatible' };
  const measure = { ...point, model: biology.model, id: 'c|standard|openai-compatible::generative::' + biology.model };
  const old = { ...config, analysisModel: biology.model, endpoint: 'https://mini.local/v1/responses', apiCompatible: true };
  const call = (reasoningControl?: 'default' | 'off') => ({
    model:biology.model, kind:'model', stage:'analysis', requestMetadata:{ reasoningControl },
  });
  const record = (diagnosticRuns: ReturnType<typeof call>[]) => ({
    completedAt: biology.recordedAt, campaignId: biology.campaignId, configurations:[old],
    results: [{ profileId: biology.profileId, status: 'success', diagnosticRuns }],
  }) as unknown as ModelEvaluationRecord;
  const recovered = biologyPromotion(measure,[biology],[record([call('off'),call('off')])]);
  expect(recovered.profile?.parameters?.omitReasoningParameter).toBe(false);
  expect(promotionIssue(recovered)).toBeUndefined();
  const defaultSetting = biologyPromotion(measure,[biology],[record([call('default')])]);
  expect(defaultSetting.profile?.parameters?.omitReasoningParameter).toBe(true);
  for (const runs of [[],[call()],[call('off'),call('default')]]) {
    expect(promotionIssue(biologyPromotion(measure,[biology],[record(runs)]))).toMatch(/non vérifiables/);
  }
  const withOneFailure = { ...biology, id: 'failed', caseId: 'B', status: 'failed', recordedAt: '2026-12-01T22:00:00Z' };
  expect(biologyPromotion(measure,[biology,withOneFailure],[record([call('off')])])).toMatchObject({
    profile: { parameters: { omitReasoningParameter:false } }, runs: 2, errors: 1,
  });
});

it('recovers the v9 Qwen hybrid reports that measured x8 before benchmarkSettings existed', async () => {
  const { recoverRadarEvidence } = await import('../../../src/evaluation/application/recoverRadarEvidence.ts');
  const { radarExecutionFingerprint } = await import('../../../src/evaluation/domain/radarCampaignResume.ts');
  const { defaultAiModelConfiguration } = await import('../../../src/shared/domain/aiModelProfiles.ts');
  const configuration = { ...defaultAiModelConfiguration, analysisModel: 'qwen/qwen3.8-27b@4bit',
    apiCompatible: true, endpoint: 'https://mini.local/api/v1/chat', criterionConcurrency: 8 as const,
    smartZoom: false, smartZoomCopyBudget: 6, analysisTemperature: .32 };
  const profile = { id: 'ai-profile-legacy', name: 'Qwen 27B 4 bits', configuration: {
    ...configuration, callScheduling: 'synchronized-waves' as const, sharedResponsesCorrection: true,
  }, mode: 'single' as const, updatedAt: '' };
  const method = 'direct-image-decision-hybrid-zoom';
  const scope = { protocol: 'arrows' as const, methodSelection: method, plannedRepetitions: 1, caseIds: ['D','E'] };
  const protocolId = 'scientific-diagram-generated-a-b-c-plus-label-pointers-classroom-raster-v9';
  const fingerprint = await radarExecutionFingerprint({ configuration, protocol:scope.protocol,
    method, plannedRepetitions:1, caseIds:scope.caseIds, rubric:{}, protocolId });
  const run = { profileId:profile.id, model: configuration.analysisModel, method, thinkingRequested:false, thinkingSetting:false,
    execution:{concurrency:8,granularity:'subcriterion'}, status:'success', score:9 };
  const entry = { id:'legacy-report', state:'finished', protocol: scope.protocol,
    revision:'751390e8147f7f3b6a6cfe6bc325ea4ccf05a2ce',
    report:{ format:'companion-scientific-diagram-fixture-report', version:9, plannedRepetitions:1,
      protocolId,rubric:{},resumeScope:scope,resumeFingerprints:{[profile.id+'::'+method]:fingerprint},
      cases:[{caseId:'D',experiments:[run]}] } } as unknown as import('../../../src/evaluation/domain/diagramLabHistory.ts').DiagramLabArchiveEntry;
  const recovered = await recoverRadarEvidence([entry],profile);
  const draft = diagramPromotion({...point, id:entry.id, model:configuration.analysisModel, scienceMethod:method},recovered);
  expect(promotionIssue(draft)).toBeUndefined();
  expect(draft.profile).toMatchObject({ validatedTransport:'lmstudio-responses', concurrency:8, scheduling:'continuous',
    parameters:{temperature:.32, sharedContext:false, smartZoom:true, smartZoomCopyBudget:6, thinking:false} });
  expect(run).not.toHaveProperty('radarProfile');
  const unknownVersion = await recoverRadarEvidence([{...entry,revision:'unverified'}],profile);
  expect(promotionIssue(diagramPromotion({...point,id:entry.id,model:configuration.analysisModel},unknownVersion))).toMatch(/non vérifiables/);
});
