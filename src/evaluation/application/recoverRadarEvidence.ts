import type { AiModelProfile } from '../../shared/domain/aiModelProfiles.ts';
import { aiTransport, endpointForTransport } from '../../shared/domain/lmStudioTransport.ts';
import { supportsSharedResponsesContext } from '../../shared/domain/sharedResponsesContext.ts';
import { recordedProfile, diagramStrategies } from '../domain/radarExecution.ts';
import { radarExecutionFingerprint, resumeFingerprintKey } from '../domain/radarCampaignResume.ts';
import type { DiagramLabArchiveEntry } from '../domain/diagramLabHistory.ts';
import type { buildScientificDiagramFixtureReport } from '../domain/scientificDiagramFixtures.ts';

type ArchivedRun = ReturnType<typeof buildScientificDiagramFixtureReport>['cases'][number]['experiments'][number];

// These published versions used the v9 fixture protocol before benchmarkSettings
// was added. An unchanged, hashed profile proves the input; the method's
// tagged implementation and the recorded execution block prove its overrides.
const legacyFixtureRevisions = new Set([
  '081e1dd6e8b368cbb24bc0d41ca2213047a7b8b5',
  '40118bb8fcdf07d0d11db6d1f3a8516ec436f4c1',
  '751390e8147f7f3b6a6cfe6bc325ea4ccf05a2ce',
]);
const fieldsIntroducedLater: ReadonlyArray<keyof AiModelProfile['configuration']> = [
  'historicalZoom', 'independentDiagramContext', 'reviewDiagramFacts', 'sharedResponsesLab',
  'sharedResponsesCorrection', 'callScheduling', 'detailedJustifications', 'multimodalPrefixMode',
];

function legacyConfiguration(configuration: AiModelProfile['configuration']) {
  const snapshot = { ...configuration };
  for (const key of fieldsIntroducedLater) delete snapshot[key];
  return snapshot;
}

function recoverRun(run: ArchivedRun, profile: AiModelProfile, legacy: boolean) {
  const settings = run.benchmarkSettings;
  const config = profile.configuration;
  if ((!settings && !legacy) || !(run.method in diagramStrategies) || run.model !== config.analysisModel ||
    typeof run.thinkingRequested !== 'boolean') return;
  if (settings && (settings.thinking !== run.thinkingSetting ||
    settings.temperature !== (config.analysisTemperature ?? null) || settings.topK !== (config.analysisTopK ?? null) ||
    settings.topP !== (config.analysisTopP ?? null) || settings.contextLength !== (config.contextLength ?? null))) return;
  if (!settings && typeof run.thinkingSetting !== 'string' && run.thinkingSetting !== run.thinkingRequested) return;
  const transport = aiTransport(config.apiCompatible,config.endpoint);
  const inspection = run.method.startsWith('parallel-');
  const decision = run.method === 'direct-image-decision-hybrid-zoom';
  const hybrid = decision || run.method.startsWith('direct-image-hybrid');
  const endpoint = (inspection || decision) && transport === 'lmstudio-chat'
    ? endpointForTransport(config.endpoint,transport,'lmstudio-responses') : config.endpoint;
  if (settings && aiTransport(config.apiCompatible,endpoint) !== settings.transport) return;
  const shared = !legacy && !inspection && (!hybrid || decision) && config.sharedResponsesCorrection && supportsSharedResponsesContext({...config,endpoint});
  // Automatic concurrency depends on calibration at execution time. Only the archived resolved level is evidence.
  const fixedBatch = run.method === 'direct-image-batch';
  if (!run.execution && !fixedBatch && (inspection || hybrid || (config.criterionByCriterion &&
    (config.callScheduling === 'synchronized-waves' || config.multimodalPrefixMode || shared)))) return;
  if (fixedBatch && run.execution && run.execution.concurrency !== 4) return;
  const think = settings?.thinking ?? run.thinkingSetting;
  const legacyZoom = decision || run.method === 'direct-image-hybrid-zoom' ? true
    : inspection ? run.method !== 'parallel-no-zoom'
      : run.method === 'direct-image-hybrid' ? false : config.smartZoom;
  return recordedProfile({ ...config,id:profile.id,name:profile.name,endpoint,thinking:run.thinkingRequested,
    thinkingLevel: typeof think === 'string' ? think : undefined,
    parallelLevel:run.execution?.concurrency,diagramGranularity:run.execution?.granularity,
    ...(legacy && { callScheduling: 'continuous', multimodalPrefixMode: undefined }),
    sharedResponsesCorrection:Boolean(shared),smartZoom:settings ? settings.zoom ?? undefined : legacyZoom },run.method);
}

/** Match the exact resumption fingerprint and the measured passage. Never rewrite the archive. */
export async function recoverRadarEvidence(entries: DiagramLabArchiveEntry[], profile?: AiModelProfile): Promise<DiagramLabArchiveEntry[]> {
  if (!profile) return entries;
  return Promise.all(entries.map(async entry => {
    const report = entry.report;
    const scope = report.resumeScope;
    if (report.format !== 'companion-scientific-diagram-fixture-report' || !scope || scope.protocol !== entry.protocol ||
      scope.plannedRepetitions !== report.plannedRepetitions || entry.trial?.comparisonId ||
      !report.cases.some(c => c.experiments.some(r => !r.radarProfile && r.profileId === profile.id))) return entry;
    const expected = report.resumeFingerprints?.[resumeFingerprintKey(profile.id,scope.methodSelection)];
    if (!expected) return entry;
    const legacy = report.version === 9 && report.protocolId === 'scientific-diagram-generated-a-b-c-plus-label-pointers-classroom-raster-v9'
      && legacyFixtureRevisions.has(entry.revision ?? '') && (!entry.trial || entry.trial.method === scope.methodSelection
        || (entry.trial.method === 'image-direct-v1' && scope.methodSelection === 'direct-image-generative'));
    const configuration = legacy ? legacyConfiguration(profile.configuration) : profile.configuration;
    const digest = await radarExecutionFingerprint({configuration,protocol:scope.protocol,method:scope.methodSelection,
      plannedRepetitions:report.plannedRepetitions,caseIds:scope.caseIds,rubric:report.rubric,protocolId:report.protocolId});
    if (expected !== digest) return { ...entry, promotionEvidenceIssue: 'L’empreinte des réglages ne correspond plus à la configuration enregistrée du modèle.' };
    return { ...entry,report:{ ...report,cases:report.cases.map(c => ({...c,experiments:c.experiments.map(r =>
      r.radarProfile || r.profileId !== profile.id || (legacy && r.method !== scope.methodSelection) ? r
        : {...r,radarProfile:recoverRun(r,{...profile,configuration},legacy)})})) } };
  }));
}
