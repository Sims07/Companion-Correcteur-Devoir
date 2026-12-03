import type { ExecutionProfile } from '../../ai-engine/api/profile.ts';
import { promotionCompatibility } from '../../ai-engine/api/promotion.ts';
import { diagramStrategies, recordedProfile } from './radarExecution.ts';
import type { TimelinePoint } from './radarTimeline.ts';
import type { BiologyRadarObservation } from './biologyTeacherRadar.ts';
import type { ModelEvaluationRecord } from './modelEvaluation.ts';
import { observationRadarProtocol } from './diagramLabRadar.ts';
import type { DiagramLabArchiveEntry } from './diagramLabHistory.ts';
import type { ExperimentalCampaign } from './experimentalCampaign.ts';

export interface Candidate {
  /** Direct publications intentionally have no campaign or measured results. */
  configurationId?: string;
  campaign: string; date: string; model: string; method: string; category: 'diagram' | 'standard' | 'mixed';
  score: number | null; runs: number; errors: number; meanMs?: number; instability?: number; repeatSpread?: number; warnings: string[];
  profile?: ExecutionProfile; incompatible?: string; evidenceIssue?: string;
}
export interface Promotion extends Candidate {
  legacySeries?: string;
  /** Undefined for older inactive revisions, whose availability cannot be assumed. */
  withdrawn?: boolean;
  profile: ExecutionProfile; id: string; version: number; active: boolean; events: { at: string; active: boolean }[];
}
export function family(c: Candidate) { return 'legacySeries' in c && typeof c.legacySeries === 'string' ? c.legacySeries : c.configurationId ? JSON.stringify(['configuration',c.configurationId,c.category]) : JSON.stringify([c.category,c.model,c.method]); }
export function fingerprint(value: unknown): string {
  return JSON.stringify(value, (_,v) => v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([a],[b]) => a.localeCompare(b))) : v);
}
export function promotionIssue(c: Candidate) {
  if (c.incompatible) return 'Incompatible avec Correction · '+c.incompatible;
  if (c.configurationId ? (c.campaign || c.score !== null || c.runs !== 0 || c.errors !== 0 || c.category === 'mixed')
    : (!Number.isFinite(c.score) || !c.campaign || !Number.isInteger(c.runs) || !Number.isInteger(c.errors) || c.errors < 0 || c.runs <= c.errors))
    return 'Données expérimentales insuffisantes · Pas de résultat de référence exploitable pour la promotion.';
  if (c.configurationId && !c.profile) return 'La configuration ne contient pas de réglages publiables.';
  if (!c.profile) return 'Réglages de campagne non vérifiables · ' + (c.evidenceIssue
    ?? 'Les résultats sont conservés, mais l’archive ne permet pas de confirmer tous les réglages appliqués.');
  if (c.profile.validatedWorkload !== c.category || !Object.values(c.profile.roles).some(r => r?.model === c.model))
    return 'Incompatible avec Correction · Le modèle ou la catégorie diffère de la campagne.';
  const incompatibility = promotionCompatibility(c.profile);
  if (incompatibility) return 'Incompatible avec Correction · '+incompatibility;
}
type Passage = { caseId?: string; score?: number | null; status: string; durationMs?: number; radarProfile?: ExecutionProfile };
function candidate(p: TimelinePoint, category: Candidate['category'], rows: Passage[], incompatible?: string): Candidate {
  const times = rows.flatMap(r => typeof r.durationMs === 'number' ? [r.durationMs] : []);
  const scores = new Map<string,number[]>();
  for (const r of rows) {
    if (!r.caseId || r.status !== 'success' || typeof r.score !== 'number' || !Number.isFinite(r.score)) continue;
    const values = scores.get(r.caseId) ?? [];
    values.push(r.score);
    scores.set(r.caseId,values);
  }
  const spreads = [...scores.values()].filter(values => values.length > 1).map(values => Math.max(...values)-Math.min(...values));
  const successful = rows.filter(r => r.status === 'success');
  const profile = successful.find(row => row.radarProfile)?.radarProfile;
  const profilesDiffer = Boolean(profile && rows.some(r => r.radarProfile && fingerprint(r.radarProfile) !== fingerprint(profile)));
  const missingSuccessfulProfile = successful.some(r => !r.radarProfile);
  return { campaign: p.id, date: p.date, method: p.label, category, model: p.model, score: p.score, runs: rows.length, repeatSpread: spreads.length ? Math.max(...spreads) : undefined,
    errors: rows.filter(r => r.status !== 'success').length, meanMs: times.length ? times.reduce((a,b) => a+b,0)/times.length : undefined,
    warnings: Object.values(p.axes).some(v => v === null) ? ['Certaines dimensions du Radar restent à mesurer.'] : [],
    profile: !profilesDiffer && !missingSuccessfulProfile ? profile : undefined,
    evidenceIssue: profilesDiffer ? 'Plusieurs configurations différentes ont été utilisées dans la même campagne.'
      : missingSuccessfulProfile ? 'Des passages ont réussi, mais leurs réglages complets ne peuvent pas être retrouvés.' : undefined, incompatible };
}
export function biologyPromotion(point: TimelinePoint, history: BiologyRadarObservation[], records: ModelEvaluationRecord[]) {
  const passages = history.filter(r => r.model === point.model && point.id ===
    [r.campaignId ?? r.id,r.protocol,[r.provider,r.method,r.model].join('::')].join('|'));
  return candidate(point,'standard',passages.map(row => {
    if (row.radarProfile) return row;
    const matches = records.filter(r => r.completedAt === row.recordedAt && r.campaignId === row.campaignId &&
      r.results.some(result => result.profileId === row.profileId && result.status === row.status));
    const cfg = matches.length === 1 ? matches[0]?.configurations.find(c => c.id === row.profileId &&
      c.analysisModel === row.model && c.correctionMethod === row.method) : undefined;
    const result = matches.length === 1 ? matches[0]?.results.find(r => r.profileId === row.profileId && r.status === row.status) : undefined;
    // Some historical records omit the option from the profile but retain what
    // actually went over the wire. Use only a consistent trace of this passage.
    let applied = cfg;
    if (cfg?.apiCompatible && !('omitReasoningParameter' in cfg)) {
      const calls = result?.diagnosticRuns?.filter(call => call.model === row.model && call.kind === 'model' && call.stage === 'analysis') ?? [];
      const controls = calls.map(call => call.requestMetadata?.reasoningControl);
      const known = controls.length > 0 && controls.every(value => value === 'default' || value === 'on' || value === 'off');
      const omissions = new Set(controls.map(value => value === 'default'));
      applied = known && omissions.size === 1 ? { ...cfg, omitReasoningParameter: omissions.has(true) } : undefined;
    }
    return { caseId:row.caseId, score:row.score, status: row.status, durationMs: row.durationMs, radarProfile: recordedProfile(applied) };
  }), passages.some(r => r.method === 'visual-decision') ? 'Protocole visuel sur corpus textuel.' : undefined);
}
export function diagramPromotion(point: TimelinePoint, entries: DiagramLabArchiveEntry[]) {
  const relevant = entries.filter(e => (e.trial?.id ?? e.id) === point.id && e.state === 'finished' && observationRadarProtocol(e.protocol));
  const rows = relevant.flatMap(entry => entry.report.format === 'companion-scientific-diagram-fixture-report'
    ? entry.report.cases.flatMap(c => c.experiments.filter(r => r.model === point.model).map(run => ({...run,caseId:c.caseId}))) : []);
  const incompatible = rows.some(r => !(r.method in diagramStrategies)) ||
    (point.scienceMethod && !(point.scienceMethod in diagramStrategies) && point.scienceMethod !== 'image-direct-v1');
  const result = candidate(point,'diagram',rows,incompatible ? 'Ce protocole du Laboratoire ne possède pas de parcours équivalent dans Correction.' : undefined);
  if (!result.profile && rows.length && !result.incompatible) {
    const recoveryIssue = relevant.find(entry => entry.promotionEvidenceIssue)?.promotionEvidenceIssue;
    if (recoveryIssue) result.evidenceIssue = recoveryIssue;
    else if (relevant.every(entry => !entry.report.resumeScope))
      result.evidenceIssue = 'Les mesures sont présentes. Cette archive ne contient pas l’instantané complet ni l’empreinte des réglages.';
  }
  if (result.profile?.strategy === 'generative' && relevant.some(e => e.trial?.diagramFacts === 'first-pass')) {
    if (!relevant.every(e => e.trial?.diagramFacts === 'first-pass')) return { ...result, profile: undefined };
    result.profile = { ...result.profile, parameters: { ...result.profile.parameters, reviewDiagramFacts: false } };
  }
  return result;
}
export function experimentalPromotion(c: ExperimentalCampaign): Candidate {
  const metrics = c.assessment?.metrics;
  const warnings = c.issues.filter(issue => /copies de classe|quantification utilisés|seuils de validation/.test(issue));
  return { campaign: c.id, date: c.createdAt, category: c.category === 'biology' ? 'standard' : c.category,
    model: c.applied.analysisModel, method: c.profile.strategy, score: metrics ? metrics.exactness * 100 : null,
    runs: c.trials.length, errors: c.trials.filter(t => t.error).length, meanMs: metrics?.meanDurationMs,
    warnings, instability: metrics?.instability, profile: c.profile, incompatible: c.issues.filter(issue => !warnings.includes(issue)).join(' ') || undefined };
}
