// @vitest-environment jsdom
import { radarSample } from './observationRadarFixture.ts';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { defaultAiModelConfiguration } from '../../src/shared/domain/aiModelProfiles.ts';
import type { BiologyRadarObservation } from '../../src/evaluation/domain/biologyTeacherRadar.ts';
import { buildBlindVisualObservationReport } from '../../src/evaluation/domain/scientificDiagramBlindGraph.ts';
import { summarizeDiagramLabReport } from '../../src/evaluation/domain/diagramLabHistory.ts';
import { DIAGRAM_SENSITIVITY_CASES } from '../../src/evaluation/domain/scientificDiagramSensitivity.ts';
import { EvaluationRadarHome } from '../../src/evaluation/ui/components/EvaluationRadarHome.tsx';

const models = ['alpha:4b', 'beta:4b', 'gamma:4b'];
const profiles = models.map((model) => ({
  id: model, name: model, mode: 'single' as const, updatedAt: '2026-11-12T08:00:00Z',
  configuration: {
    ...defaultAiModelConfiguration, endpoint: 'http://localhost:1234', analysisModel: model, visionModel: model,
    generativeModel: model, correctionMethod: 'generative' as const,
  },
}));
const historicalEntries = models.slice(0, 2).map((model, index) => summarizeDiagramLabReport(
  buildBlindVisualObservationReport(DIAGRAM_SENSITIVITY_CASES.map((item) => ({
    caseId: item.id, profileId: model, profileName: model, model,
    repetition: 1, status: 'success' as const, durationMs: 2500,
    observations: { ...item.gold }, arrowCount: 2, containmentCount: 1,
  })), 1, '2026-11-12T08:0' + index + ':00Z'), 'finished',
));

const entries = models.slice(0, 2).map(model => radarSample('reference', 1, model, model, model));
function observation(model: string, caseId: string, protocol: 'standard' | 'contract'): BiologyRadarObservation {
  const positives = caseId === 'A' ? 10 : caseId === 'B' ? 0 : 5;
  return {
    id: protocol + ':' + model + ':' + caseId, profile: model, profileId: model, model,
    provider: 'openai-compatible', method: 'generative', protocol, caseId,
    recordedAt: '2026-11-12T08:00:00Z', status: 'success',
    referenceScore: 8, score: model === 'beta:4b' ? 7 : 8,
    decisions: Array.from({ length: 10 }, (_, index) => ({
      id: 'q' + index, expected: (index < positives ? 1 : 0) as 0 | 1,
      awarded: model === 'beta:4b' && index === 0 ? 0 : index < positives ? 1 : 0,
    })),
  };
}
const history = [
  ...models.slice(0, 2).flatMap((model) => ['A', 'B', 'C', 'D', 'E', 'F', 'G']
    .map((caseId) => observation(model, caseId, 'contract'))),
  ...['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((caseId) =>
    observation('gamma:4b', caseId, 'standard')),
];

it('overlays real scientific and biological scores with consistent colors, and never invents missing biology scores', async () => {
  const node = document.createElement('div');
  document.body.append(node);
  const root = createRoot(node);
  await act(async () => root.render(createElement(EvaluationRadarHome, {
    entries, history, profiles, model: 'alpha:4b', choose: vi.fn(), busy: false,
    manage: vi.fn(), details: vi.fn(), campaigns: vi.fn(), runScience: vi.fn(), runBiology: vi.fn(),
  })));

  const science = node.querySelector('article[aria-label="Schémas scientifiques"]')!;
  const biology = node.querySelector('article[aria-label="Biologie"]')!;
  expect(node.querySelectorAll('.radar-home-legend')).toHaveLength(0);
  expect(science.querySelectorAll('[data-radar-model]')).toHaveLength(1);
  const click = async (label: string) => {
    const button = [...node.querySelectorAll('button')].find((item) => item.textContent?.trim() === label);
    expect(button, 'Button ' + label).toBeTruthy();
    await act(async () => (button as HTMLButtonElement).click());
  };

  await click('Comparer les LLM');
  expect(node.querySelector('.radar-home-compare-chip')?.textContent).toContain('beta:4b');
  expect(science.querySelectorAll('[data-radar-model]')).toHaveLength(2);
  expect(biology.querySelectorAll('[data-radar-model]')).toHaveLength(2);
  expect(biology.querySelectorAll('[data-radar-model] polygon')).toHaveLength(2);
  const legend = science.querySelector('.radar-home-legend')!;
  const colors = [...legend.querySelectorAll<HTMLElement>('.radar-home-legend-color')].map((el) => el.style.background);
  expect(colors).toHaveLength(2);
  expect(colors[0]).not.toEqual(colors[1]);
  expect(biology.querySelectorAll('.radar-home-legend-item')).toHaveLength(2);
  expect(biology.textContent).toContain('Note globale');

  const add = node.querySelector<HTMLSelectElement>('select[aria-label="Ajouter un LLM à la comparaison"]')!;
  await act(async () => {
    add.value = 'gamma:4b';
    add.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(science.querySelectorAll('[data-radar-model]')).toHaveLength(3);
  expect(science.querySelectorAll('[data-radar-model="gamma:4b"] polygon, [data-radar-model="gamma:4b"] circle')).toHaveLength(0);
  expect(science.querySelector('.radar-home-legend')?.textContent).toContain('Non évalué');
  // gamma was measured in a DIFFERENT protocol and must never enter the contract comparison.
  expect(biology.querySelectorAll('[data-radar-model]')).toHaveLength(2);
  expect(biology.querySelector('.radar-home-legend')?.textContent).not.toContain('gamma:4b');

  const remove = node.querySelector<HTMLButtonElement>('button[aria-label="Retirer beta:4b · Think Off de la comparaison"]')!;
  await act(async () => remove.click());
  expect(biology.querySelectorAll('[data-radar-model]')).toHaveLength(1);
  await click('Masquer la comparaison');
  expect(node.querySelectorAll('.radar-home-legend')).toHaveLength(0);
  expect(science.querySelectorAll('[data-radar-model]')).toHaveLength(1);

  await act(async () => root.unmount());
  node.remove();
});


it('keeps the same color for an LLM even when the primary has no result in one domain', async () => {
  const node = document.createElement('div');
  document.body.append(node);
  const root = createRoot(node);
  await act(async () => root.render(createElement(EvaluationRadarHome, {
    entries, history, profiles, model: 'gamma:4b', choose: vi.fn(), busy: false,
    manage: vi.fn(), details: vi.fn(), campaigns: vi.fn(), runScience: vi.fn(), runBiology: vi.fn(),
  })));
  const compare = [...node.querySelectorAll('button')].find((button) =>
    button.textContent?.trim() === 'Comparer les LLM')!;
  await act(async () => (compare as HTMLButtonElement).click());
  const science = node.querySelector('article[aria-label="Schémas scientifiques"]')!;
  const biology = node.querySelector('article[aria-label="Biologie"]')!;
  expect(node.querySelector('.radar-home-compare-chip')?.textContent).toContain('alpha:4b');
  expect(biology.querySelectorAll('[data-radar-model]')).toHaveLength(1);
  expect(biology.querySelector('[data-radar-model] polygon')?.getAttribute('stroke')).toBe('#287a8d');
  expect(science.querySelector('[data-radar-model="alpha:4b"] circle')?.getAttribute('fill')).toBe('#287a8d');
  const swatch = biology.querySelector<HTMLElement>('.radar-home-legend-color');
  expect(swatch?.style.backgroundColor).toBe('rgb(40, 122, 141)');
  await act(async () => root.unmount());
  node.remove();
});

it('recalculates historical biology scores instead of showing stale stored five-axis snapshots', async () => {
  const { biologyPoints } = await import('../../src/evaluation/domain/radarTimeline.ts');
  const old = history.filter(row => row.model === 'alpha:4b').map(row => ({
    ...row, campaignId: 'historical-biology',
  }));
  const computed = biologyPoints(old)[0]!;
  expect(computed.score).toBe(100);
  const withSnapshot = old.map((row, index) => ({
    ...row, timeline: index === 0 ? {
      ...computed, score: 13, axes: { 'Justesse de la note': 13 },
    } : undefined,
  }));

  const node = document.createElement('div');
  const root = createRoot(node);
  await act(async () => root.render(createElement(EvaluationRadarHome, {
    entries: [], history: withSnapshot, profiles, model: 'alpha:4b', choose: vi.fn(),
    busy: false, manage: vi.fn(), details: vi.fn(), campaigns: vi.fn(),
    runScience: vi.fn(), runBiology: vi.fn(),
  })));
  const open = [...node.querySelectorAll<HTMLButtonElement>('button')]
    .find(button => button.textContent === 'Analyse des méthodes')!;
  // The first "Analyse des méthodes" button is for scientific diagrams.
  const biologyOpen = [...node.querySelectorAll<HTMLButtonElement>('article[aria-label="Biologie"] button')]
    .find(button => button.textContent === 'Analyse des méthodes')!;
  expect(open).toBeTruthy();
  await act(async () => biologyOpen.click());
  const point = node.querySelector<HTMLButtonElement>('.method-lab .trend-point')!;
  expect(point.getAttribute('aria-label')).toContain('100/100');
  expect(point.getAttribute('aria-label')).not.toContain('13/100');
  expect(node.querySelector('.method-lab')?.textContent).toContain('Absence d’erreur majeure');
  await act(async () => root.unmount());
});

it('selects a dated score and runs its saved method again for the same model', async () => {
  const node = document.createElement('div');
  const root = createRoot(node);
  const runScience = vi.fn();
  const previous = { ...entries[0]!, trial: { id: 'old', method: 'graph-first-v1' as const,
    weights: (await import('../../src/evaluation/domain/diagramLabRadar.ts')).RADAR_PRESETS.balanced } };
  await act(async () => root.render(createElement(EvaluationRadarHome, {
    entries: [previous], history: [], profiles, model: models[0]!, choose: vi.fn(), busy: false,
    manage: vi.fn(), details: vi.fn(), campaigns: vi.fn(), runScience, runBiology: vi.fn(),
  })));
  const open = [...node.querySelectorAll<HTMLButtonElement>('article:first-child button')].find(b => b.textContent === 'Analyse des méthodes')!;
  await act(async () => open.click());
  const buttons = [...node.querySelectorAll<HTMLButtonElement>('.method-lab button')];
  await act(async () => buttons.find(b => b.textContent?.startsWith('Choisir cette méthode'))!.click());
  await act(async () => buttons.find(b => b.textContent === 'Évaluer avec cette méthode')!.click());
  const request = runScience.mock.calls[0]![0];
  expect(request.trial.method).toBe('graph-first-v1');
  expect(request.trial.id).not.toBe('old');
  expect(request.steps.at(-1).graphVariant).toBe('isolated-arrows-outside');
  await act(async () => root.unmount());
});

it('exports the selected scientific model with its frozen score, weights and relevant case evidence', async () => {
  const { buildRadarTimelineExport } = await import('../../src/evaluation/domain/radarTimelineExport.ts');
  const { sciencePoints } = await import('../../src/evaluation/domain/radarTimeline.ts');
  const { RADAR_PRESETS } = await import('../../src/evaluation/domain/diagramLabRadar.ts');
  const first = historicalEntries[0]!;
  const group = [{...first, trial: {id: 'trial', method: 'pixel-v1' as const, weights: RADAR_PRESETS.balanced}}];
  const points = sciencePoints(group, RADAR_PRESETS.scientific);
  points[0]!.score = 42;
  const report = buildRadarTimelineExport('diagrams', models[0]!, points, [...group, entries[1]!], history,
    RADAR_PRESETS.scientific, '2026-11-14');
  expect(report.trials).toHaveLength(1);
  expect(report.trials[0]).toMatchObject({score:42, scoreType:'partial', scoreOrigin:'recorded'});
  expect(report.campaigns).toHaveLength(1);
  expect(report.campaigns![0]).toMatchObject({trialId:'trial', weights:RADAR_PRESETS.balanced});
  expect(report.campaigns![0]!.cases).toHaveLength(6);
  expect(JSON.stringify(report)).not.toContain(models[1]);
});

it('launches every remaining scientific strategy as independent, sequentially executable trials', async () => {
  const node = document.createElement('div');
  const root = createRoot(node);
  const runScienceBatch = vi.fn();
  await act(async () => root.render(createElement(EvaluationRadarHome, {
    entries: [entries[0]!], history: [], profiles, model: models[0]!, choose: vi.fn(), busy: false,
    manage: vi.fn(), details: vi.fn(), campaigns: vi.fn(), runScience: vi.fn(), runBiology: vi.fn(),
    runScienceBatch,
  })));
  const open = [...node.querySelectorAll<HTMLButtonElement>('article:first-child button')]
    .find(button => button.textContent === 'Analyse des méthodes')!;
  await act(async () => open.click());
  const launch = [...node.querySelectorAll<HTMLButtonElement>('.method-lab button')]
    .find(button => button.textContent?.startsWith('Évaluer toutes les méthodes restantes'))!;
  expect(launch.textContent).toContain('(6)');
  const methodSelect = node.querySelector<HTMLSelectElement>('.lab-launch select')!;
  await act(async () => {
    methodSelect.value = 'graph-first-v2';
    methodSelect.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(methodSelect.value).toBe('graph-first-v2');
  expect(node.querySelector('.radar-method-help')?.textContent)
    .toContain('quel que soit le choix affiché');
  await act(async () => launch.click());
  expect(runScienceBatch).toHaveBeenCalledOnce();
  const requests = runScienceBatch.mock.calls[0]![0];
  expect(requests.map((request: {trial: {method: string}}) => request.trial.method))
    .toEqual(['image-direct-v1', 'parallel-no-zoom', 'direct-image-batch', 'graph-first-v1',
        'graph-first-v2', 'direct-image-generative-thinking']);
  expect(new Set(requests.map((request: {trial: {id: string}}) => request.trial.id)).size).toBe(6);
  expect(requests.every((request: {modelId: string; steps: unknown[]}) =>
    request.modelId === models[0] && request.steps.length === 2)).toBe(true);
  await act(async () => root.unmount());
});

it('offers only biology methods without all measured axes and disables batching while running', async () => {
  const node = document.createElement('div');
  const root = createRoot(node);
  const runBiologyBatch = vi.fn();
  const render = async (busy: boolean) => act(async () => root.render(createElement(EvaluationRadarHome, {
    entries: [entries[0]!], history, profiles, model: models[0]!, choose: vi.fn(), busy,
    manage: vi.fn(), details: vi.fn(), campaigns: vi.fn(), runScience: vi.fn(), runBiology: vi.fn(),
    runBiologyBatch,
  })));
  await render(false);
  const open = [...node.querySelectorAll<HTMLButtonElement>('article[aria-label="Biologie"] button')]
    .find(button => button.textContent === 'Analyse des méthodes')!;
  await act(async () => open.click());
  const launch = [...node.querySelectorAll<HTMLButtonElement>('.method-lab button')]
    .find(button => button.textContent?.startsWith('Évaluer toutes les méthodes restantes'))!;
  expect(launch.textContent).toContain('(1)');
  await act(async () => launch.click());
  expect(runBiologyBatch).toHaveBeenCalledWith('alpha:4b', ['standard']);
  await render(true);
  expect(launch.disabled).toBe(true);
  await act(async () => root.unmount());
});

it('starts every remaining scientific method sequentially as separate two-battery radar trials in a single click', async () => {
  const node = document.createElement('div');
  const root = createRoot(node);
  const runScienceBatch = vi.fn();
  await act(async () => root.render(createElement(EvaluationRadarHome, {
    entries, history, profiles, model: models[0]!, choose: vi.fn(), busy: false,
    manage: vi.fn(), details: vi.fn(), campaigns: vi.fn(), runScience: vi.fn(),
    runBiology: vi.fn(), runScienceBatch,
  })));
  const section = node.querySelector('article[aria-label="Schémas scientifiques"]')!;
  const open = [...section.querySelectorAll('button')].find(button => button.textContent === 'Analyse des méthodes')!;
  await act(async () => (open as HTMLButtonElement).click());
  const button = [...node.querySelectorAll<HTMLButtonElement>('.method-lab button')]
    .find(button => button.textContent === 'Évaluer toutes les méthodes restantes (6)')!;
  expect(button).toBeTruthy();
  expect(button.disabled).toBe(false);
  await act(async () => button.click());
  expect(runScienceBatch).toHaveBeenCalledTimes(1);
  const requests = runScienceBatch.mock.calls[0]![0] as Array<{
    trial: {id: string; method: string}; steps: Array<{protocol: string}>;
    profileId: string; modelId?: string;
  }>;
  expect(requests).toHaveLength(6);
  expect(new Set(requests.map(request => request.trial.id)).size).toBe(6);
  expect(requests.map(request => request.trial.method)).toEqual(
    (await import('../../src/evaluation/domain/radarTimeline.ts')).OBSERVATION_SCIENCE_METHOD_IDS
      .filter(method => method !== 'direct-image-systemone' && method !== 'vision-then-analysis' && !['direct-image-logprobs','direct-image-hybrid','direct-image-hybrid-zoom','direct-image-decision-hybrid-zoom','parallel-historical-zoom','parallel-adaptive-zoom'].includes(method)));
  for (const request of requests) {
    expect(request.steps.map(step => step.protocol)).toEqual(['reference','arrows']);
    expect(request.profileId).toBe('alpha:4b');
    expect(request.modelId).toBe('alpha:4b');
  }
  await act(async () => root.unmount());
});

it('only queues unmeasured biology methods for the selected profile', async () => {
  const node = document.createElement('div');
  const root = createRoot(node);
  const runBiologyBatch = vi.fn();
  await act(async () => root.render(createElement(EvaluationRadarHome, {
    entries, history, profiles, model: models[0]!, choose: vi.fn(), busy: false,
    manage: vi.fn(), details: vi.fn(), campaigns: vi.fn(), runScience: vi.fn(),
    runBiology: vi.fn(), runBiologyBatch,
  })));
  const section = node.querySelector('article[aria-label="Biologie"]')!;
  const open = [...section.querySelectorAll('button')].find(button => button.textContent === 'Analyse des méthodes')!;
  await act(async () => (open as HTMLButtonElement).click());
  const launch = [...node.querySelectorAll<HTMLButtonElement>('.method-lab button')]
    .find(button => button.textContent === 'Évaluer toutes les méthodes restantes (1)')!;
  expect(launch).toBeTruthy();
  await act(async () => launch.click());
  expect(runBiologyBatch).toHaveBeenCalledWith('alpha:4b', ['standard']);
  await act(async () => root.unmount());
});

it('prevents starting a batch while another evaluation is in progress', async () => {
  const node = document.createElement('div');
  const root = createRoot(node);
  const runScienceBatch = vi.fn();
  await act(async () => root.render(createElement(EvaluationRadarHome, {
    entries, history, profiles, model: models[0]!, choose: vi.fn(), busy: true,
    manage: vi.fn(), details: vi.fn(), campaigns: vi.fn(), runScience: vi.fn(),
    runBiology: vi.fn(), runScienceBatch,
  })));
  const open = [...node.querySelectorAll<HTMLButtonElement>('article:first-child button')]
    .find(button => button.textContent === 'Analyse des méthodes')!;
  await act(async () => open.click());
  const launch = [...node.querySelectorAll<HTMLButtonElement>('.method-lab button')]
    .find(button => button.textContent?.startsWith('Évaluer toutes les méthodes restantes'))!;
  expect(launch.disabled).toBe(true);
  await act(async () => root.unmount());
});

it('keeps four successive scientific methods as four independently selectable radars', async () => {
  const { RADAR_PRESETS } = await import('../../src/evaluation/domain/diagramLabRadar.ts');
  const methods = ['image-direct-v1', 'graph-first-v1', 'graph-first-v2', 'direct-image-generative-thinking'] as const;
  const completed = methods.map((method, index) => ({
    ...entries[0]!,
    id: 'saved-method-' + index,
    createdAt: '2026-11-14T12:0' + index + ':00Z',
    trial: { id: 'campaign-method-' + index, method, weights: RADAR_PRESETS.balanced },
  }));
  const node = document.createElement('div');
  const root = createRoot(node);
  await act(async () => root.render(createElement(EvaluationRadarHome, {
    entries: completed, history: [], profiles, model: models[0]!, choose: vi.fn(), busy: false,
    manage: vi.fn(), details: vi.fn(), campaigns: vi.fn(), runScience: vi.fn(), runBiology: vi.fn(),
  })));
  const open = [...node.querySelectorAll<HTMLButtonElement>('article:first-child button')]
    .find(button => button.textContent === 'Analyse des méthodes')!;
  await act(async () => open.click());
  const table = [...node.querySelectorAll<HTMLTableElement>('.method-lab table')]
    .find(candidate => candidate.caption?.textContent === 'Dernier essai de chaque méthode')!;
  expect(table.querySelectorAll('tbody tr')).toHaveLength(4);
  const gallery = node.querySelectorAll<HTMLButtonElement>('.lab-radar-gallery-card');
  expect(gallery).toHaveLength(4);
  expect(node.querySelectorAll('.lab-radar-gallery-card svg[role="img"]')).toHaveLength(4);
  await act(async () => gallery[3]!.click());
  expect(gallery[3]!.getAttribute('aria-pressed')).toBe('true');
  for (const method of methods) {
    const { scienceMethods } = await import('../../src/evaluation/domain/radarTimeline.ts');
    expect(table.textContent).toContain(scienceMethods[method].label);
  }
  await act(async () => root.unmount());
});


it('audits the active scientific methods and schedules only pending method trials from one button', async () => {
  const node = document.createElement('div');
  document.body.append(node);
  const root = createRoot(node);
  const runScienceBatch = vi.fn();
  const runScience = vi.fn();
  await act(async () => root.render(createElement(EvaluationRadarHome, {
    entries: [entries[0]!], history: [], profiles: [profiles[0]!], model: 'alpha:4b',
    choose: vi.fn(), busy: false, manage: vi.fn(), details: vi.fn(), campaigns: vi.fn(),
    runScience, runBiology: vi.fn(), runScienceBatch,
  })));
  const analyse = [...node.querySelectorAll<HTMLButtonElement>('button')].find(button =>
    button.textContent?.trim() === 'Analyse des méthodes')!;
  await act(async () => analyse.click());
  const audit = node.querySelector('section[aria-label="État des 13 méthodes scientifiques"]')!;
  expect(audit).toBeTruthy();
  expect(audit.querySelectorAll('tbody tr')).toHaveLength(13);
  expect(audit.textContent).toContain('Non testé');
  expect(audit.textContent).toContain('/7');
  const launch = [...node.querySelectorAll<HTMLButtonElement>('button')].find(button =>
    button.textContent?.includes('Évaluer toutes les méthodes restantes (6)'))!;
  expect(launch.disabled).toBe(false);
  await act(async () => launch.click());
  const requests = runScienceBatch.mock.calls[0]![0] as Array<{
    trial: {id:string; method:string}; steps: Array<{protocol:string}>;
  }>;
  expect(requests).toHaveLength(6);
  expect(new Set(requests.map(item => item.trial.method)).size).toBe(6);
  expect(requests.every(item => item.steps.length === 2)).toBe(true);
  const targeted = audit.querySelector<HTMLButtonElement>('tbody tr button')!;
  await act(async () => targeted.click());
  expect(runScience).toHaveBeenCalledWith(expect.objectContaining({
    trial: expect.objectContaining({method: 'image-direct-v1'}),
    steps: expect.arrayContaining([expect.objectContaining({protocol: 'reference'})]),
  }));
  await act(async () => root.unmount());
  node.remove();
});

it.each([
  ['https://mac.local/api/v1/chat', true],
  ['https://mac.local/v1/chat/completions', true],
  ['https://example.com/v1/responses', false],
] as const)('explains or launches the hybrid radar for %s', async (endpoint, allowed) => {
  const node = document.createElement('div');
  const root = createRoot(node);
  const runScience = vi.fn();
  const profile = { ...profiles[0]!, configuration: { ...profiles[0]!.configuration, endpoint, apiCompatible: true } };
  await act(async () => root.render(createElement(EvaluationRadarHome, {
    entries: [], history: [], profiles: [profile], model: profile.id, choose: vi.fn(), busy: false,
    manage: vi.fn(), details: vi.fn(), campaigns: vi.fn(), runScience, runBiology: vi.fn(), initialLab: 'diagrams',
  })));
  const select = [...node.querySelectorAll('select')].find(el => [...el.options].some(option => option.value === 'direct-image-hybrid'))!;
  await act(async () => {
    select.value = 'direct-image-hybrid';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const launch = [...node.querySelectorAll('button')].find(el => el.textContent === 'Évaluer avec cette méthode')!;
  expect(launch.disabled).toBe(!allowed);
  if (allowed) {
    await act(async () => launch.click());
    expect(runScience).toHaveBeenCalledWith(expect.objectContaining({
      profileId: profile.id, trial: expect.objectContaining({ method: 'direct-image-hybrid' }),
      steps: expect.arrayContaining([expect.objectContaining({ method: 'direct-image-hybrid' })]),
    }));
  } else {
    expect(node.textContent).toContain('Configurez une adresse LM Studio locale');
    expect(runScience).not.toHaveBeenCalled();
  }
  await act(async () => root.unmount());
});


it('launches independent image batch from the ordinary scientific radar even if profile splitting is off', async () => {
  const node = document.createElement('div');
  const root = createRoot(node);
  const runScience = vi.fn();
  const profile = { ...profiles[0]!, configuration: { ...profiles[0]!.configuration, criterionByCriterion: false } };
  await act(async () => root.render(createElement(EvaluationRadarHome, {
    entries: [], history: [], profiles: [profile], model: profile.id, choose: vi.fn(), busy: false,
    manage: vi.fn(), details: vi.fn(), campaigns: vi.fn(), runScience, runBiology: vi.fn(),
  })));
  try {
    const open = [...node.querySelectorAll<HTMLButtonElement>('article[aria-label="Schémas scientifiques"] button')]
      .find(button => button.textContent === 'Analyse des méthodes')!;
    await act(async () => open.click());
    const select = node.querySelector<HTMLSelectElement>('.lab-launch select')!;
    expect([...select.options].some(option => option.value === 'direct-image-batch')).toBe(true);
    await act(async () => {
      select.value = 'direct-image-batch';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const launch = [...node.querySelectorAll<HTMLButtonElement>('.method-lab button')]
      .find(button => button.textContent === 'Évaluer avec cette méthode')!;
    expect(launch.disabled).toBe(false);
    await act(async () => launch.click());
    expect(runScience).toHaveBeenCalledWith(expect.objectContaining({
      profileId: profile.id, trial: expect.objectContaining({ method: 'direct-image-batch' }),
      steps: [expect.objectContaining({protocol: 'reference', method: 'direct-image-batch'}),
        expect.objectContaining({protocol: 'arrows', method: 'direct-image-batch'})],
    }));
  } finally { await act(async () => root.unmount()); }
});

it('retries a complete image batch as a fresh trial using the selected configuration', async () => {
  window.localStorage.clear();
  const node = document.createElement('div');
  document.body.append(node);
  const root = createRoot(node);
  const runScience = vi.fn();
  const { RADAR_PRESETS } = await import('../../src/evaluation/domain/diagramLabRadar.ts');
  const { scienceMethods } = await import('../../src/evaluation/domain/radarTimeline.ts');
  const profile = profiles[0]!;
  const otherProfile = {...profile, id: 'same-model-other-profile'};
  const trial = {id: 'previous-batch', method: 'direct-image-batch' as const, weights: RADAR_PRESETS.balanced};
  const completed = [radarSample('reference', 3, profile.configuration.analysisModel, profile.id),
    radarSample('arrows', 1, profile.configuration.analysisModel, profile.id)]
    .map(entry => ({...entry, trial}));
  const original = JSON.stringify(completed);
  const render = async (busy: boolean, availableProfiles = [otherProfile, profile]) => {
    await act(async () => root.render(createElement(EvaluationRadarHome, {
      entries: completed, history: [], profiles: availableProfiles, model: profile.id,
      choose: vi.fn(), busy, manage: vi.fn(), details: vi.fn(), campaigns: vi.fn(),
      runScience, runBiology: vi.fn(), initialLab: 'diagrams',
    })));
  };
  const row = () => [...node.querySelectorAll<HTMLTableRowElement>('.radar-method-audit tbody tr')]
    .find(tr => tr.textContent?.includes(scienceMethods['direct-image-batch'].label))!;
  const retry = () => [...row().querySelectorAll<HTMLButtonElement>('button')]
    .find(button => button.textContent?.trim() === 'Réessayer')!;
  try {
    await render(false);
    expect(row().textContent).toContain('Complet');
    expect(row().textContent).toContain('11/11');
    expect(row().textContent).not.toContain('Relancer les manquants');
    expect(retry().disabled).toBe(false);
    await act(async () => retry().click());
    const first = runScience.mock.calls[0]![0];
    expect(first).toMatchObject({
      profileId: profile.id, modelId: profile.configuration.analysisModel,
      trial: {id: expect.any(String), method: 'direct-image-batch'},
      steps: [
        {protocol: 'reference', method: 'direct-image-batch', repetitions: 3},
        {protocol: 'arrows', method: 'direct-image-batch', repetitions: 1},
      ],
    });
    expect(first.trial.id).not.toBe(trial.id);
    expect(first.steps.every((step: {resume?: unknown}) => !step.resume)).toBe(true);
    await render(true);
    expect(retry().disabled).toBe(true);
    await act(async () => retry().click());
    expect(runScience).toHaveBeenCalledTimes(1);
    await render(false);
    await act(async () => retry().click());
    expect(runScience.mock.calls[1]![0].trial.id).not.toBe(first.trial.id);
    expect(JSON.stringify(completed)).toBe(original);
    await render(false, [otherProfile]);
    expect(retry().disabled).toBe(true);
  } finally {
    await act(async () => root.unmount());
    node.remove();
    window.localStorage.clear();
  }
});
