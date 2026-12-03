import type { AiModelProfile } from '../../shared/domain/aiModelProfiles.ts';
import { aiTransport, endpointForTransport } from '../../shared/domain/lmStudioTransport.ts';
import { supportsSharedResponsesContext } from '../../shared/domain/sharedResponsesContext.ts';
import { recordedProfile, diagramStrategies } from '../domain/radarExecution.ts';
import { radarExecutionFingerprint, resumeFingerprintKey } from '../domain/radarCampaignResume.ts';
import type { DiagramLabArchiveEntry } from '../domain/diagramLabHistory.ts';
import type { buildScientificDiagramFixtureReport } from '../domain/scientificDiagramFixtures.ts';

type ArchivedRun = ReturnType<typeof buildScientificDiagramFixtureReport>['cases'][number]['experiments'][number];

function recoverRun(run: ArchivedRun, profile: AiModelProfile) {
  const settings = run.benchmarkSettings;
  const config = profile.configuration;
  if (!settings || !(run.method in diagramStrategies) || run.model !== config.analysisModel ||
    typeof run.thinkingRequested !== 'boolean' || settings.thinking !== run.thinkingSetting ||
    settings.temperature !== (config.analysisTemperature ?? null) || settings.topK !== (config.analysisTopK ?? null) ||
    settings.topP !== (config.analysisTopP ?? null) || settings.contextLength !== (config.contextLength ?? null)) return;
  const transport = aiTransport(config.apiCompatible,config.endpoint);
  const inspection = run.method.startsWith('parallel-');
  const decision = run.method === 'direct-image-decision-hybrid-zoom';
  const hybrid = decision || run.method.startsWith('direct-image-hybrid');
  const endpoint = (inspection || decision) && transport === 'lmstudio-chat'
    ? endpointForTransport(config.endpoint,transport,'lmstudio-responses') : config.endpoint;
  if (aiTransport(config.apiCompatible,endpoint) !== settings.transport) return;
  const shared = !inspection && (!hybrid || decision) && config.sharedResponsesCorrection && supportsSharedResponsesContext({...config,endpoint});
  // Automatic concurrency depends on calibration at execution time. Only the archived resolved level is evidence.
  if (!run.execution && (inspection || hybrid || run.method === 'direct-image-batch' || (config.criterionByCriterion &&
    (config.callScheduling === 'synchronized-waves' || config.multimodalPrefixMode || shared)))) return;
  return recordedProfile({ ...config,id:profile.id,name:profile.name,endpoint,thinking:run.thinkingRequested,
    thinkingLevel: typeof settings.thinking === 'string' ? settings.thinking : undefined,
    parallelLevel:run.execution?.concurrency,diagramGranularity:run.execution?.granularity,
    sharedResponsesCorrection:Boolean(shared),smartZoom:settings.zoom ?? undefined },run.method);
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
    const digest = await radarExecutionFingerprint({configuration:profile.configuration,protocol:scope.protocol,method:scope.methodSelection,
      plannedRepetitions:report.plannedRepetitions,caseIds:scope.caseIds,rubric:report.rubric,protocolId:report.protocolId});
    if (expected !== digest) return entry;
    return { ...entry,report:{ ...report,cases:report.cases.map(c => ({...c,experiments:c.experiments.map(r =>
      r.radarProfile || r.profileId !== profile.id ? r : {...r,radarProfile:recoverRun(r,profile)})})) } };
  }));
}
