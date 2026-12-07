import { describe, expect, it } from 'vitest';
import type { DiagramLabArchiveEntry, DiagramLabProtocol } from '../../../src/evaluation/domain/diagramLabHistory.ts';
import { radarEvaluationOutcome, planRadarModelEvaluation } from '../../../src/evaluation/domain/diagramLabRadarLaunch.ts';
import { DIAGRAM_SENSITIVITY_CASES } from '../../../src/evaluation/domain/scientificDiagramSensitivity.ts';
import { SCIENTIFIC_DIAGRAM_FIXTURES, SCIENTIFIC_DIAGRAM_LABEL_POINTER_TARGET, fixturePointerScoreDifference } from '../../../src/evaluation/domain/scientificDiagramFixtures.ts';
import { describeDiagramCampaign } from '../../../src/evaluation/domain/diagramCampaignVerdict.ts';
import { trialSteps } from '../../../src/evaluation/domain/radarTimeline.ts';
import { scienceMethodProgress } from '../../../src/evaluation/domain/radarMethodProgress.ts';
import { buildDiagramLabRadar, diagnoseUnmeasuredRadarAxis, compareRadarCommonAxes, observedRadarScore, RADAR_PRESETS, rankDiagramLabRadar, validRadarWeights } from '../../../src/evaluation/domain/diagramLabRadar.ts';

function sample(protocol: Exclude<DiagramLabProtocol, 'personal'>, createdAt: string, repetitions = 1): DiagramLabArchiveEntry {
  const fixture = protocol === 'reference' || protocol === 'arrows';
  const ids = protocol === 'reference' ? ['A', 'B', 'C'] : protocol === 'arrows' ? ['D', 'E']
    : DIAGRAM_SENSITIVITY_CASES.map((c) => c.id);
  const cases = ids.map((id) => {
    const gold = fixture ? protocol === 'reference' ? { 'structure::visible': 'present' }
      : { [SCIENTIFIC_DIAGRAM_LABEL_POINTER_TARGET]: id === 'D' ? 'present' : 'absent' }
      : DIAGRAM_SENSITIVITY_CASES.find((c) => c.id === id)?.gold ?? {};
    const experiments = Array.from({ length: repetitions }, (_, index) => ({
      profileId: 'profile-q', profileName: 'Qwen Vision', model: 'qwen:4b', repetition: index + 1,
      status: 'success', method: 'direct-image-generative', durationMs: 37_000_000, providerDurationMs: 60_000,
      ...(protocol === 'graph' ? { zoom: false, observations: { ...gold } }
        : { observations: Object.entries(gold).map(([key, choice]) => ({ key, choice })) }),
    }));
    return { caseId: id, gold, experiments, label: id, summaries: [], ...(protocol === 'semantic' ? { promptMode: 'standard' } : {}) };
  });
  const report = {
    format: fixture ? 'companion-scientific-diagram-fixture-report' :
      protocol === 'semantic' ? 'companion-scientific-diagram-sensitivity-report' : 'companion-scientific-diagram-blind-graph-report',
    promptVariant: 'baseline', promptModes: ['standard'], createdAt, plannedRepetitions: repetitions,
    localOnly: true, cases, statistics: [], summaries: [], experiments: [],
  };
  return {
    id: protocol + ':' + createdAt, protocol, createdAt, savedAt: createdAt, state: 'finished',
    title: protocol, plannedRepetitions: repetitions, profiles: ['Qwen Vision'], experimentCount: ids.length * repetitions,
    successfulCount: ids.length * repetitions, localOnly: true,
    report: report as unknown as DiagramLabArchiveEntry['report'],
  };
}

const complete = (reps = 1) => (['reference', 'arrows', 'semantic', 'graph'] as const)
  .map((protocol, index) => sample(protocol, '2026-11-10T' + (12 + index) + ':00:00Z', reps));

describe('scientific benchmark 9-axis radar', () => {
  it('builds all nine axes from four complete one-click batteries, but requires repetitions for stability', () => {
    const candidate = buildDiagramLabRadar(complete())[0]!;
    expect(candidate.axes.graphics.value).toBe(100);
    expect(candidate.axes.arrows.value).toBe(100);
    expect(candidate.axes.precision.value).toBe(100);
    expect(candidate.axes.biology.value).toBe(100);
    expect(candidate.axes.relations.value).toBe(100);
    expect(candidate.axes.robustness.value).toBe(100);
    expect(candidate.axes.coverage.value).toBe(100);
    expect(candidate.axes.speed.value).toBe(50);
    expect(candidate.axes.stability.value).toBeNull();
    expect(candidate.measured).toBe(8);
    expect(candidate.complete).toBe(false);
    expect(rankDiagramLabRadar([candidate], RADAR_PRESETS.scientific)[0]?.weightedScore).toBeNull();
  });
  it('explains missing native graph timings without fabricating a 9th scored axis', () => {
    const entries = complete(3);
    const graph = structuredClone(entries[3]!);
    const report = graph.report as unknown as { cases: Array<{
      experiments: Array<{ providerDurationMs?: number | null; durationMs: number }>;
    }> };
    for (const testCase of report.cases) {
      for (const run of testCase.experiments) {
        delete run.providerDurationMs;
        // A sleeping browser can report hours; this must never become native Ollama time.
        run.durationMs = 37_000_000;
      }
    }
    const candidate = buildDiagramLabRadar([...entries.slice(0, 3), graph], 'model')[0]!;
    expect(candidate.axes.speed.value).toBeNull();
    expect(candidate.axes.speed.reason).toMatch(/33\/51 passages mesurés/);
    expect(candidate.axes.speed.reason).toMatch(/Graphe des relations/);
    expect(candidate.axes.speed.reason).toMatch(/les durées historiques du navigateur ne sont pas réutilisées/);
    expect(candidate.measured).toBe(8);
    expect(candidate.complete).toBe(false);
    expect(rankDiagramLabRadar([candidate], RADAR_PRESETS.scientific)[0]?.weightedScore).toBeNull();
    // New reports containing providerDurationMs are scoreable on the same data.
    expect(buildDiagramLabRadar(entries, 'model')[0]?.axes.speed.value).toBe(50);
  });

  it('scores completed LM Studio campaigns using explicit client timing, not a fabricated Ollama duration', () => {
    const entries = complete(3).map(entry => structuredClone(entry));
    for (const entry of entries) {
      if (!('cases' in entry.report)) continue;
      for (const item of entry.report.cases) {
        for (const run of item.experiments) {
          Reflect.deleteProperty(run, 'providerDurationMs');
          Object.assign(run, { clientDurationMs: 120_000, durationMs: 37_000_000 });
        }
      }
    }
    const candidate = buildDiagramLabRadar(entries, 'model')[0]!;
    expect(candidate.measured).toBe(9);
    expect(candidate.complete).toBe(true);
    expect(candidate.axes.speed.value).toBe(33.3);
    expect(candidate.axes.speed.reason).toContain('chronométrées par l’application');
    expect(candidate.axes.speed.evidence.every(item =>
      item.detail === 'Durée observée par l’application (ms)')).toBe(true);
    expect(rankDiagramLabRadar([candidate], RADAR_PRESETS.scientific)[0]?.weightedScore).not.toBeNull();
  });

  it('prefers native durations and explains mixed sources without relying on old wall time', () => {
    const entries = complete(3).map(entry => structuredClone(entry));
    const graph = entries.find(entry => entry.protocol === 'graph')!;
    if (!('cases' in graph.report)) throw Error('Graph report required');
    for (const item of graph.report.cases) for (const run of item.experiments) {
      Reflect.deleteProperty(run, 'providerDurationMs');
      Object.assign(run, { clientDurationMs: 120_000 });
    }
    // A native 60-second call remains native despite a client elapsed time.
    const other = entries[0]!;
    if (!('cases' in other.report)) throw Error('Fixture report required');
    for (const item of other.report.cases) for (const run of item.experiments) {
      Object.assign(run, { clientDurationMs: 900_000 });
    }
    const candidate = buildDiagramLabRadar(entries, 'model')[0]!;
    expect(candidate.measured).toBe(9);
    expect(candidate.axes.speed.reason).toContain('Mesure mixte');
    expect(candidate.axes.speed.evidence.some(item =>
      item.detail === 'Durée native du moteur (ms)')).toBe(true);
    expect(candidate.axes.speed.evidence.some(item =>
      item.detail === 'Durée observée par l’application (ms)')).toBe(true);
  });

  it('builds an honest weighted score after three independent repetitions per case', () => {
    const candidate = buildDiagramLabRadar(complete(3))[0]!;
    expect(candidate.axes.stability.value).toBe(100);
    expect(candidate.complete).toBe(true);
    expect(rankDiagramLabRadar([candidate], RADAR_PRESETS.balanced)[0]?.weightedScore).toBe(94.4);
    expect(candidate.axes.biology.evidence[0]?.protocol).toBe('semantic');
  });
  it('regrades legacy A/B/C decisions against the current 19-target reference without rewriting archives', () => {
    const legacy = structuredClone(sample('reference', '2026-11-11T12:00:00Z'));
    const cases = (legacy.report as unknown as { cases: Array<{
      caseId: string; gold: Record<string, string>;
      experiments: Array<{ observations: Array<{ key: string; choice: string }> }>;
    }> }).cases;
    for (const item of cases) {
      const current = SCIENTIFIC_DIAGRAM_FIXTURES.find((fixture) => fixture.id === item.caseId)!;
      item.gold = { ...current.gold };
      if (item.caseId === 'A') item.gold['title::title-subject'] = 'present';
      if (item.caseId === 'C') item.gold['title::title-emphasis'] = 'absent';
      // Simulate visual decisions already matching the reviewed truth, but saved
      // with a stale reference v5: the archive itself must remain immutable.
      item.experiments[0]!.observations = Object.entries(current.gold)
        .map(([key, choice]) => ({ key, choice }));
    }
    const before = JSON.stringify(legacy);
    const radar = buildDiagramLabRadar([legacy])[0]!;
    expect(radar.axes.graphics.value).toBe(100);
    expect(radar.axes.precision.value).toBe(100);
    expect(radar.axes.graphics.evidence[0]).toMatchObject({ observed: 57, total: 57 });
    expect(JSON.stringify(legacy)).toBe(before);
    expect(cases[0]!.gold['title::title-subject']).toBe('present');
    expect(cases[2]!.gold['title::title-emphasis']).toBe('absent');
  });

  it('shows 35/38 reading decisions (92.1%) separately from 1/2 arrow decisions (50%) in an archived D/E test', () => {
    const entry = structuredClone(sample('arrows', '2026-11-14T12:23:00Z'));
    const cases = (entry.report as unknown as { cases: Array<{
      caseId: string; gold: Record<string, string>;
      experiments: Array<{ observations: Array<{ key: string; choice: string }> }>;
    }> }).cases;
    for (const item of cases) {
      const fixture = SCIENTIFIC_DIAGRAM_FIXTURES.find((value) => value.id === item.caseId)!;
      item.gold = { ...fixture.gold };
      const incorrect = item.caseId === 'D' ? ['drawing::drawing-page']
        : ['drawing::drawing-page', SCIENTIFIC_DIAGRAM_LABEL_POINTER_TARGET];
      item.experiments[0]!.observations = Object.entries(item.gold).map(([key, choice]) => ({
        key, choice: incorrect.includes(key) ? choice === 'present' ? 'absent' : 'present' : choice,
      }));
    }
    const model = buildDiagramLabRadar([entry], 'model')[0]!;
    expect(model.axes.precision.value).toBe(92.1);
    expect(model.axes.precision.evidence).toEqual([expect.objectContaining({
      protocol: 'arrows', observed: 35, total: 38,
    })]);
    expect(model.axes.arrows.value).toBe(50);
    expect(model.axes.coverage.value).toBe(100);
    expect(model.axes.graphics.value).toBeNull();
    const combined = buildDiagramLabRadar([entry, sample('reference', '2026-11-14T12:00:00Z')], 'model')[0]!;
    expect(combined.axes.precision.value).toBe(92.7); // (35 + 3) / (38 + 3)
    expect(combined.axes.precision.evidence.map((source) => [source.protocol, source.observed, source.total]))
      .toEqual([['reference', 3, 3], ['arrows', 35, 38]]);
  });

  // Reproduces the Dec 4 v9 export: successful but globally unscored runs,
  // both categorical verdicts partial despite a real difference in the points.
  function scoredPointerPair(d: number | null, e: number | null) {
    const entry = sample('arrows', '2026-12-04T09:25:06Z');
    const report = entry.report as unknown as {
      version: number;
      cases: Array<{
        caseId: string; gold: Record<string, string>; expectedPoints: Record<string, number>;
        experiments: Array<{ score: number | null; observations: Array<{
          key: string; choice: string; awardedPoints?: number | null; maxPoints?: number;
          decisionSource?: string; teacherReviewRequested?: boolean;
        }> }>;
      }>;
    };
    report.version = 9;
    for (const item of report.cases) {
      const fixture = SCIENTIFIC_DIAGRAM_FIXTURES.find(value => value.id === item.caseId)!;
      item.gold = { ...fixture.gold };
      item.expectedPoints = { ...fixture.referencePoints };
      const points = item.caseId === 'D' ? d : e;
      item.experiments[0]!.score = null;
      item.experiments[0]!.observations = Object.entries(item.gold).map(([key, choice]) =>
        key === SCIENTIFIC_DIAGRAM_LABEL_POINTER_TARGET
          ? { key, choice: points === null ? 'uncertain' : points === 0 ? 'absent' : points === 0.68 ? 'present' : 'partial',
              awardedPoints: points, maxPoints: 0.68, decisionSource: 'scored-proposal', teacherReviewRequested: false }
          : { key, choice: key === 'title::title-below' ? 'uncertain' : choice,
              teacherReviewRequested: key === 'title::title-below' });
    }
    return { entry, report };
  }

  it('recomputes the archived partial D/E grades as 75/100, independently of other unscored targets', () => {
    const { entry } = scoredPointerPair(0.57, 0.23);
    const before = JSON.stringify(entry);
    const axis = buildDiagramLabRadar([entry], 'model')[0]!.axes.arrows;
    expect(axis.value).toBe(75);
    expect(axis.evidence).toEqual([
      expect.objectContaining({ observed: 1.02, total: 1.36 }),
      expect.objectContaining({ observed: 0, total: 2 }),
    ]);
    expect(axis.reason).toContain('0,34 / 0,68 pt');
    if (entry.report.format !== 'companion-scientific-diagram-fixture-report') throw Error('Fixture required');
    expect(fixturePointerScoreDifference(entry.report, { profileId: 'profile-q', model: 'qwen:4b',
      method: 'direct-image-generative', repetition: 1 })).toBe(0.34);
    expect(JSON.stringify(entry)).toBe(before);
  });

  it('replays the Dec 7 archive with both proposed grades flagged for review in the campaign and radar', () => {
    const { entry, report } = scoredPointerPair(0.57, 0.50);
    for (const item of report.cases) {
      item.experiments[0]!.observations.find(observation => observation.key === SCIENTIFIC_DIAGRAM_LABEL_POINTER_TARGET)!.teacherReviewRequested = true;
      item.experiments[0]!.score = item.caseId === 'D' ? 9.12 : 8.20;
    }
    const before = JSON.stringify(entry);
    const verdict = describeDiagramCampaign(entry);
    expect(verdict.measured).toBe(true);
    expect(verdict.scores).toEqual([expect.objectContaining({ value: 55.1 })]);
    const axis = buildDiagramLabRadar([entry])[0]!.axes.arrows;
    expect(axis.value).toBe(55.1);
    expect(axis.reason).toContain('0,07 / 0,68 pt');
    expect(axis.reason).toContain('Accord catégoriel exact : 0/2');
    expect(axis.reason).toContain('Vérification humaine demandée : 2/2');
    expect(axis.evidence).toEqual([
      expect.objectContaining({ observed: 0.75, total: 1.36 }),
      expect.objectContaining({ observed: 0, total: 2 }),
    ]);
    const previous = sample('arrows', '2026-11-14T12:23:00Z');
    const reference = sample('reference', '2026-12-03T12:00:00Z', 3);
    const combined = buildDiagramLabRadar([entry, previous, reference])[0]!;
    expect(combined.axes.arrows.value).toBe(55.1);
    expect(combined.axes.graphics.value).toBe(100);
    expect(combined.axes.stability.value).toBe(100);
    expect(JSON.stringify(entry)).toBe(before);
  });

  it('measures exact grades and truly inverted grades at the endpoints', () => {
    expect(buildDiagramLabRadar([scoredPointerPair(0.68, 0).entry])[0]!.axes.arrows.value).toBe(100);
    expect(buildDiagramLabRadar([scoredPointerPair(0, 0.68).entry])[0]!.axes.arrows.value).toBe(0);
    expect(buildDiagramLabRadar([scoredPointerPair(0.34, 0.34).entry])[0]!.axes.arrows.value).toBe(50);
  });

  it('does not turn a missing, invalid or uncertain target grade into an actual zero', () => {
    for (const points of [null, -0.01, 0.69, Number.NaN]) {
      const { entry } = scoredPointerPair(0.57, points);
      expect(buildDiagramLabRadar([entry])[0]!.axes.arrows.value).toBeNull();
    }
    const { entry, report } = scoredPointerPair(0.57, 0.23);
    const pointer = report.cases[1]!.experiments[0]!.observations.find(item => item.key === SCIENTIFIC_DIAGRAM_LABEL_POINTER_TARGET)!;
    pointer.teacherReviewRequested = true;
    expect(buildDiagramLabRadar([entry])[0]!.axes.arrows.value).toBe(75);
    if (entry.report.format !== 'companion-scientific-diagram-fixture-report') throw Error('Fixture required');
    const pair = { profileId: 'profile-q', model: 'qwen:4b', method: 'direct-image-generative', repetition: 1 };
    expect(fixturePointerScoreDifference(entry.report, pair)).toBe(0.34);
    // Review does not make genuinely unresolved observations measurable.
    pointer.choice = 'non renseigné';
    expect(buildDiagramLabRadar([entry])[0]!.axes.arrows.value).toBeNull();
    expect(fixturePointerScoreDifference(entry.report, pair)).toBeNull();
  });

  it('names the specific blockers in each passage without an inferred score', () => {
    const { entry, report } = scoredPointerPair(0.57, 0.23);
    const [control, altered] = report.cases.map(item => item.experiments[0]!.observations
      .find(observation => observation.key === SCIENTIFIC_DIAGRAM_LABEL_POINTER_TARGET)!);
    control!.teacherReviewRequested = true;
    altered!.maxPoints = 0.67;
    let axis = buildDiagramLabRadar([entry])[0]!.axes.arrows;
    expect(axis.value).toBeNull();
    expect(axis.reason).not.toContain('Dessin D');
    expect(axis.reason).toContain('Dessin E, passage 1 : maximum enregistré incompatible avec le barème de référence');

    altered!.maxPoints = 0.68;
    altered!.awardedPoints = null;
    axis = buildDiagramLabRadar([entry])[0]!.axes.arrows;
    expect(axis.reason).toContain('Dessin E, passage 1 : aucun point enregistré pour ce sous-critère');
    expect(axis.reason).not.toContain('Dessin D');
    expect(axis.evidence).toEqual([expect.objectContaining({ observed: 1, total: 2 })]);

    altered!.awardedPoints = 0.7;
    expect(buildDiagramLabRadar([entry])[0]!.axes.arrows.reason).toContain('points enregistrés hors barème');
    altered!.awardedPoints = 0.23;
    altered!.choice = 'uncertain';
    expect(buildDiagramLabRadar([entry])[0]!.axes.arrows.reason).toContain('décision non tranchée');
    expect(buildDiagramLabRadar([entry])[0]!.axes.arrows.value).toBeNull();
  });

  it('keeps the original categorical measure for decision-only archives without inventing point grades', () => {
    const entry = sample('arrows', '2026-11-14T12:23:00Z');
    const axis = buildDiagramLabRadar([entry])[0]!.axes.arrows;
    expect(axis.value).toBe(100);
    expect(axis.reason).toContain('accord catégoriel exact');
    expect(axis.reason).toContain('points non disponibles');
    expect(axis.evidence[0]).toMatchObject({ observed: 2, total: 2 });
  });

  it('does not mistake unfinished graphs, unobserved mutations or failed results for a zero', () => {
    const data = complete();
    const graph = data[3]!;
    const partial = {
      ...graph, report: { ...graph.report, cases: (graph.report as { cases: Array<{caseId:string}> }).cases
        .filter((c) => c.caseId !== 'S5') },
    } as unknown as DiagramLabArchiveEntry;
    const candidate = buildDiagramLabRadar([data[0]!, data[1]!, data[2]!, partial])[0]!;
    expect(candidate.axes.relations.value).toBeNull();
    expect(candidate.axes.robustness.value).toBeNull();
    expect(candidate.complete).toBe(false);
  });
  it('keeps the most recent COMPLETE run instead of silently replacing it with an interrupted one', () => {
    const data = complete(3);
    const latest = sample('reference', '2026-11-11T12:00:00Z', 3);
    const cases = (latest.report as { cases: Array<{caseId:string}> }).cases.filter((c) => c.caseId === 'A');
    latest.report = { ...latest.report, cases } as DiagramLabArchiveEntry['report'];
    const result = buildDiagramLabRadar([latest, ...data])[0]!;
    expect(result.axes.graphics.value).toBe(100);
    expect(result.axes.graphics.evidence[0]?.reportId).toBe(data[0]!.id);
  });
  it('preserves a valid three-pass stability report when a newer single-pass battery is recorded', () => {
    const repeated = sample('arrows', '2026-11-11T09:00:00Z', 3);
    const recent = sample('arrows', '2026-11-11T10:00:00Z', 1);
    const model = buildDiagramLabRadar([recent, repeated], 'model')[0]!;
    expect(model.axes.arrows.evidence[0]?.reportId).toBe(recent.id);
    expect(model.axes.stability.value).toBe(100);
    expect(model.axes.stability.evidence[0]?.reportId).toBe(repeated.id);
  });

  it('fills the exact two remaining batteries: A/B/C once and D/E three times', () => {
    const all = complete();
    const measured = [all[2]!, all[3]!,
      sample('reference', '2026-11-11T13:00:00Z', 1),
      sample('arrows', '2026-11-11T13:01:00Z', 3)];
    const result = radarEvaluationOutcome(measured, 'qwen:4b');
    expect(result).toMatchObject({ measured: 9, complete: true, missing: [] });
  });

  it('checks real archived measurements after a complete auto-run, not simply API success', () => {
    expect(radarEvaluationOutcome([], 'qwen:4b')).toMatchObject({ measured: 0, complete: false });
    const incomplete = radarEvaluationOutcome(complete(), 'qwen:4b');
    expect(incomplete).toMatchObject({ measured: 8, complete: false });
    expect(incomplete.missing.map((axis) => axis.id)).toEqual(['stability']);
    const full = radarEvaluationOutcome(complete(3), 'qwen:4b');
    expect(full).toMatchObject({ measured: 9, complete: true, missing: [] });
    const unrelated = radarEvaluationOutcome(complete(3), 'other:4b');
    expect(unrelated).toMatchObject({ measured: 0, complete: false });
  });

  it('closes a 7/9 radar with only the archived A/B/C three-pass series', () => {
    const existing = [
      sample('arrows', '2026-11-11T13:00:00Z'),
      sample('semantic', '2026-11-11T13:01:00Z'),
      sample('graph', '2026-11-11T13:02:00Z'),
    ];
    expect(radarEvaluationOutcome(existing, 'qwen:4b')).toMatchObject({
      measured: 7, complete: false,
    });
    expect(radarEvaluationOutcome([
      sample('reference', '2026-11-11T13:03:00Z', 3), ...existing,
    ], 'qwen:4b')).toMatchObject({ measured: 9, complete: true, missing: [] });
  });

  it('explains whether A/B/C was never archived or produced no usable rubric decisions', () => {
    expect(diagnoseUnmeasuredRadarAxis([], 'qwen3.5:4b', 'graphics')).toMatch(/Aucune campagne/);
    const reference = structuredClone(sample('reference', '2026-11-11T14:00:00Z', 1));
    const cases = (reference.report as unknown as { cases: Array<{
      experiments: Array<{ observations: Array<{ key: string; choice: string }> }>;
    }> }).cases;
    for (const item of cases) for (const run of item.experiments) {
      run.observations = [{ key: 'structure::visible', choice: 'uncertain' }];
    }
    expect(buildDiagramLabRadar([reference], 'model')[0]?.axes.graphics.value).toBeNull();
    expect(diagnoseUnmeasuredRadarAxis([reference], 'qwen:4b', 'graphics'))
      .toMatch(/aucune décision exploitable/);
    expect(diagnoseUnmeasuredRadarAxis([reference], 'another:4b', 'graphics'))
      .toMatch(/Aucune campagne/);
  });

  it('explains incomplete D/E three-pass repetitions instead of promising a stability score', () => {
    expect(diagnoseUnmeasuredRadarAxis(complete(), 'qwen:4b', 'stability'))
      .toMatch(/Aucune série de trois passages/);
    const arrows = structuredClone(sample('arrows', '2026-11-11T14:01:00Z', 3));
    const cases = (arrows.report as unknown as { cases: Array<{
      experiments: Array<{ status: string }>;
    }> }).cases;
    cases[1]!.experiments[2]!.status = 'failed';
    expect(buildDiagramLabRadar([arrows], 'model')[0]?.axes.stability.value).toBeNull();
    expect(diagnoseUnmeasuredRadarAxis([arrows], 'qwen:4b', 'stability'))
      .toContain('5/6 passages réussis');
  });

  it('compares methods only on common observed axes, refusing a weak three-axis ranking', () => {
    const candidates = buildDiagramLabRadar(complete(3), 'method');
    const methods = candidates.filter((candidate) => !candidate.methods.some((method) => method.startsWith('blind-graph')));
    const graph = candidates.filter((candidate) => candidate.methods.some((method) => method.startsWith('blind-graph')));
    expect(methods).toHaveLength(1);
    const full = buildDiagramLabRadar(complete(3))[0]!;
    expect(compareRadarCommonAxes([full, { ...full, id: 'another' }], RADAR_PRESETS.scientific).commonAxes).toHaveLength(9);
    expect(compareRadarCommonAxes([methods[0]!, graph[0]!], RADAR_PRESETS.scientific).rows.every((row) => row.score === null)).toBe(true);
    expect(compareRadarCommonAxes([full], RADAR_PRESETS.scientific).rows[0]?.score).toBeNull();
  });

  it('keeps explicit profile/method groupings distinct, and validates weight configuration', () => {
    expect(buildDiagramLabRadar(complete(), 'method')).toHaveLength(2);
    expect(validRadarWeights({ ...RADAR_PRESETS.balanced, speed: -1 })).toBe(false);
    expect(validRadarWeights({ ...RADAR_PRESETS.balanced, graphics: 0, arrows: 0, precision: 0, biology: 0, relations: 0, robustness: 0, stability: 0, coverage: 0, speed: 0 })).toBe(false);
    expect(validRadarWeights(RADAR_PRESETS.scientific)).toBe(true);
  });
  it('groups scientific evidence by the actual LLM, not a saved profile label', () => {
    const entries = complete(3);
    const model = buildDiagramLabRadar(entries, 'model');
    expect(model).toHaveLength(1);
    expect(model[0]).toMatchObject({ id: 'qwen:4b', name: 'qwen:4b', measured: 9, complete: true });
    expect(rankDiagramLabRadar(model, RADAR_PRESETS.balanced)[0]?.weightedScore).toBe(94.4);
  });

  it('accepts two profiles using the same LLM in one campaign without marking the series incomplete', () => {
    const entry = structuredClone(sample('reference', '2026-11-11T09:00:00Z', 3));
    const report = entry.report as unknown as { cases: Array<{experiments: Array<{
      profileId: string; profileName: string; model: string
    }>}> };
    for (const c of report.cases) {
      c.experiments.push(...c.experiments.map((run) => ({
        ...run, profileId: 'alternative-profile', profileName: 'Un autre profil', model: 'qwen:4b',
      })));
    }
    const result = buildDiagramLabRadar([entry], 'model');
    expect(result).toHaveLength(1);
    expect(result[0]?.axes.graphics.value).toBe(100);
    expect(result[0]?.axes.arrows.value).toBeNull();
  });

  it('offers saved LLMs before the first benchmark, without inventing missing scores', () => {
    const candidates = buildDiagramLabRadar([], 'model', [
      { id: 'saved-a', name: 'Vision locale', configuration: { visionModel: 'vision:4b', analysisModel: 'decision:3b' } },
      { id: 'saved-b', name: 'Autre libellé', configuration: { visionModel: 'vision:4b', analysisModel: 'decision:3b' } },
    ]);
    expect(candidates.map((candidate) => candidate.id).sort()).toEqual(['decision:3b', 'vision:4b']);
    for (const candidate of candidates) {
      expect(candidate.measured).toBe(0);
      expect(candidate.complete).toBe(false);
      expect(rankDiagramLabRadar([candidate], RADAR_PRESETS.scientific)[0]?.weightedScore).toBeNull();
      expect(observedRadarScore(candidate, RADAR_PRESETS.scientific)).toBeNull();
    }
  });

  it('never credits a model with another model’s graph evidence or missing-axis zeros', () => {
    const entries = complete(3);
    const differentGraph = structuredClone(entries[3]!);
    const report = differentGraph.report as unknown as { cases: Array<{ experiments: Array<{ model: string }> }> };
    for (const c of report.cases) for (const run of c.experiments) run.model = 'other-vision:9b';
    const models = buildDiagramLabRadar([...entries.slice(0, 3), differentGraph], 'model');
    const grading = models.find((model) => model.id === 'qwen:4b')!;
    const graph = models.find((model) => model.id === 'other-vision:9b')!;
    expect(grading.axes.relations.value).toBeNull();
    expect(grading.complete).toBe(false);
    expect(graph.axes.graphics.value).toBeNull();
    expect(graph.complete).toBe(false);
    expect(rankDiagramLabRadar([grading], RADAR_PRESETS.balanced)[0]?.weightedScore).toBeNull();
    expect(observedRadarScore(grading, RADAR_PRESETS.balanced)).toBeGreaterThan(0);
  });

  it('ignores legacy runs without a model identifier instead of crashing the radar', () => {
    const historic = structuredClone(sample('graph', '2026-11-11T15:00:00Z'));
    const report = historic.report as unknown as {
      cases: Array<{ experiments: Array<{ model?: string }> }>;
    };
    for (const c of report.cases) for (const run of c.experiments) delete run.model;
    expect(buildDiagramLabRadar([historic], 'model')).toEqual([]);
    expect(buildDiagramLabRadar([historic], 'model', [{
      id: 'old-config', name: 'Ancien profil',
      configuration: { visionModel: 'vision:4b', analysisModel: '' },
    }])[0]?.measured).toBe(0);
  });

});

it('freezes the weighted score and the executable graph method for each independent trial', async () => {
  const { sciencePoints, trialSteps } = await import('../../../src/evaluation/domain/radarTimeline.ts');
  const { createDiagramLabArchiveWriter } = await import('../../../src/evaluation/application/diagramLabArchiveWriter.ts');
  const archive = new Map<string, DiagramLabArchiveEntry>();
  const writer = createDiagramLabArchiveWriter({ list: async () => [...archive.values()], save: async e => { archive.set(e.id, e); } });
  const reports = complete(3);
  for (const row of reports) {
    writer.register(row.createdAt, {id: 'first', method: 'leaders-v1', weights: RADAR_PRESETS.balanced});
    await writer.save(row.report, 'finished');
  }
  const frozen = [...archive.values()].at(-1)!.timeline![0]!;
  expect(frozen).toMatchObject({id: 'first', scienceMethod: 'leaders-v1', score: 94.4});
  expect(trialSteps('leaders-v1').at(-1)?.graphVariant).toBe('pixel-leaders-v1');
  expect(trialSteps('guided-v1').at(-1)?.graphVariant).toBe('isolated-arrows-outside');
  const second = sample('graph', '2026-11-13T17:00:00Z');
  writer.register(second.createdAt, {id: 'second', method: 'guided-v1', weights: RADAR_PRESETS.scientific});
  await writer.save(second.report, 'finished');
  expect([...archive.values()].at(-1)?.timeline?.[0]?.axes['Qualité graphique']).toBeNull();
  expect(frozen.score).toBe(94.4);
  expect(sciencePoints([second], RADAR_PRESETS.scientific)[0]?.scienceMethod).toBeUndefined();
});

it('identifies the actual archived method independently of the D/E battery title', async () => {
  const { sciencePoints } = await import('../../../src/evaluation/domain/radarTimeline.ts');
  const row = sample('arrows', '2026-11-14T09:16:00Z');
  row.title = 'Traits de rappel · D/E';
  if (row.report.format !== 'companion-scientific-diagram-fixture-report') throw Error();
  for (const c of row.report.cases) for (const run of c.experiments) run.method = 'graph-first-v1';
  expect(sciencePoints([row], RADAR_PRESETS.scientific)[0]).toMatchObject({
    label:'Image → graphe → correction · v1', scienceMethod:'graph-first-v1', protocolLabel:row.title,
  });
});

describe('drawings of observation without directed-arrow experiments', () => {
  it('scores seven axes using only A/B/C and D/E, never archived semantic or graph evidence', () => {
    const entries = complete(3);
    const reference = entries[0]!;
    const cases = (reference.report as unknown as { cases: Array<{
      caseId: string; gold: Record<string, string>;
      experiments: Array<{ observations: Array<{ key: string; choice: string }> }>;
    }> }).cases;
    for (const item of cases) {
      const fixture = SCIENTIFIC_DIAGRAM_FIXTURES.find(row => row.id === item.caseId)!;
      item.gold = { ...fixture.gold };
      for (const run of item.experiments) run.observations = Object.entries(item.gold).map(([key, choice]) => ({
        key, choice: item.caseId === 'C' && key === 'understanding::understanding-interphase' ? 'present' : choice,
      }));
    }
    const before = JSON.stringify(entries);
    const current = buildDiagramLabRadar(entries, 'model', [], true)[0]!;
    expect(current.complete).toBe(true);
    expect(current.measured).toBe(7);
    expect(current.axes.biology.value).toBeCloseTo(91.7, 1);
    expect(current.axes.biology.evidence[0]?.protocol).toBe('reference');
    expect(current.axes.relations.value).toBeNull();
    expect(current.axes.robustness.value).toBeNull();
    expect(current.axes.speed.evidence.map(item => item.protocol).sort()).toEqual(['arrows', 'reference']);
    expect(rankDiagramLabRadar([current], RADAR_PRESETS.balanced)[0]?.weightedScore).not.toBeNull();
    expect(planRadarModelEvaluation(current, entries)).toBeNull();
    expect(buildDiagramLabRadar(entries, 'model')[0]?.axes.relations.value).toBe(100);
    expect(JSON.stringify(entries)).toBe(before);
  });
  it('does not schedule directed-arrow batteries, even when an old graph archive exists', () => {
    const entries = [sample('graph', '2026-11-10T15:00:00Z')];
    const profile = { id: 'profile-q', name: 'Qwen', configuration: { analysisModel: 'qwen:4b', visionModel: '' } };
    const candidate = buildDiagramLabRadar(entries, 'model', [profile], true)[0]!;
    expect(candidate.measured).toBe(0);
    expect(planRadarModelEvaluation(candidate, entries)?.steps.map(step => step.protocol)).toEqual(['reference', 'arrows']);
    expect(trialSteps('direct-image-hybrid', true).map(step => step.protocol)).toEqual(['reference', 'arrows']);
    expect(scienceMethodProgress(entries, 'qwen:4b', true).find(item => item.method === 'direct-image-hybrid')?.steps.map(step => step.protocol)).toEqual(['reference', 'arrows']);
    expect(scienceMethodProgress(entries, 'qwen:4b', true).some(item => item.method === 'pixel-v1')).toBe(false);
  });
});
