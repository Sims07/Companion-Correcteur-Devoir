// @vitest-environment jsdom
import { DiagramFixtureResults } from '../../src/evaluation/ui/components/DiagramFixtureResults.tsx';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultAiModelConfiguration, type AiModelProfile } from '../../src/shared/domain/aiModelProfiles.ts';
import type { RadarMissingTestRequest } from '../../src/evaluation/domain/diagramLabRadarLaunch.ts';
import { ScientificDiagramProtocolPanel } from '../../src/evaluation/ui/components/ScientificDiagramProtocolPanel.tsx';
import { buildScientificDiagramFixtureReport } from '../../src/evaluation/domain/scientificDiagramFixtures.ts';

const profile: AiModelProfile = {
  id: 'saved-profile', name: 'Qwen Vision', mode: 'single', updatedAt: '2026-11-10T10:00:00Z',
  configuration: { ...defaultAiModelConfiguration, visionModel: 'vision:4b',
    analysisModel: 'vision:4b', generativeModel: 'vision:4b', correctionMethod: 'generative' },
};
const plan: RadarMissingTestRequest = {
  id: 42, profileId: profile.id, profileName: profile.name, axis: 'graphics',
  trial: { id: 'trial-439', method: 'pixel-v1', weights: {
    graphics: 1, arrows: 1, precision: 1, biology: 1, relations: 1,
    robustness: 1, stability: 1, coverage: 1, speed: 1,
  } },
  steps: [{ protocol: 'reference', repetitions: 1, method: 'direct-image-generative',
    promptMode: 'standard', graphVariant: 'baseline', zoom: false }],
};

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('scientific automatic protocol runner invoked from radar', () => {
  it('starts exactly one existing A/B/C protocol for the targeted saved profile, with no manual upload', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true,
      blob: async () => new Blob(['fake-webp'], { type: 'image/webp' }),
    })));
    const container = document.createElement('div');
    const root = createRoot(container);
    let releaseFixture!: () => void;
    const fixtureFinished = new Promise<void>((resolve) => { releaseFixture = resolve; });
    const onRunFixtures = vi.fn(async (request: { cases: { id: string }[] }) => {
      // Simulate a long local inference to verify immediate progress is visible.
      await fixtureFinished;
      return {
        cases: request.cases.map(({ id }) => ({ caseId: id, experiments: [{ status: 'success' }] })),
      } as unknown as ReturnType<typeof buildScientificDiagramFixtureReport>;
    });
    const onPrepareImages = vi.fn(async (files: File[]) => files.map((file) => ({
      fileName: file.name, base64: 'ZmFrZQ==', mimeType: file.type,
    })));
    const consumed = vi.fn();
    const busyChange = vi.fn();
    const onAutoStepChange = vi.fn();
    const props = {
      selectedProfiles: [profile], busy: false, progress: '', onPrepareImages,
      onRun: vi.fn(), onRunFixtures, onRunSensitivity: vi.fn(), onRunBlindGraph: vi.fn(),
      onStop: vi.fn(), report: null, fixtureReport: null, sensitivityReport: null, blindGraphReport: null,
      onClearReport: vi.fn(), onClearFixtureReport: vi.fn(), onClearSensitivityReport: vi.fn(),
      onClearBlindGraphReport: vi.fn(), autoRequest: plan,
      onAutoRequestConsumed: consumed, onAutoBusyChange: busyChange, onAutoStepChange,
    };
    await act(async () => root.render(createElement(ScientificDiagramProtocolPanel, props)));
    await vi.waitFor(() => expect(onRunFixtures).toHaveBeenCalledTimes(1));
    const actual = onRunFixtures.mock.calls[0]![0];
    expect(actual.cases.map((item) => item.id)).toEqual(['A', 'B', 'C']);
    expect(onPrepareImages).toHaveBeenCalledTimes(3);
    expect(consumed).toHaveBeenCalledOnce();
    expect(consumed).toHaveBeenCalledWith(42);
    expect(busyChange).toHaveBeenCalledWith(true);
    expect(onAutoStepChange).toHaveBeenCalledWith(plan, 0);
    const status = container.querySelector('[aria-label="Suivi du lancement depuis le radar"]')?.textContent;
    expect(status).toContain('Batterie 1/1');
    expect(status).toContain('Stratégie choisie : Graphe · détecteur des petites pointes (#439)');
    expect(status).toContain('Moteur utilisé : Image → génératif direct');
    const automaticEngine = container.querySelector('[aria-label="Moteur de la batterie automatique"]');
    expect(automaticEngine?.textContent).toContain('Moteur réellement exécuté pour cette batterie');
    expect(automaticEngine?.textContent).toContain('Image → génératif direct');
    expect(automaticEngine?.textContent).toContain('détecteur des petites pointes (#439)');
    // The manual method picker must not masquerade an automatic strategy.
    expect(container.querySelector('#diagram-method-selection')).toBeNull();
    await act(async () => { releaseFixture(); });
    await vi.waitFor(() => expect(busyChange).toHaveBeenLastCalledWith(false));
    expect(container.textContent).toContain('Batteries terminées');
    // Manual controls become available again once the automatic run ends.
    expect(container.querySelector('#diagram-method-selection')).not.toBeNull();
    await act(async () => root.render(createElement(ScientificDiagramProtocolPanel, props)));
    expect(onRunFixtures).toHaveBeenCalledTimes(1);
    await act(async () => root.unmount());
  });

  it('verifies persisted measurements only after the entire multi-battery series', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true,
      blob: async () => new Blob(['fake-webp'], { type: 'image/webp' }),
    })));
    // D/E are bundled SVGs, rasterized by the browser before reaching the IA.
    // jsdom lacks Image.decode, object URLs and canvas rendering by default.
    const NativeURL = URL;
    vi.stubGlobal('URL', class extends NativeURL {
      static createObjectURL() { return 'blob:mock-diagram'; }
      static revokeObjectURL() { /* local mock */ }
    });
    vi.stubGlobal('Image', class {
      src = '';
      naturalWidth = 100;
      naturalHeight = 100;
      async decode() { /* simulated browser decode */ }
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
      callback(new Blob(['png'], { type: 'image/png' }));
    });
    const container = document.createElement('div');
    const root = createRoot(container);
    const events: string[] = [];
    const request: RadarMissingTestRequest = {
      ...plan, modelId: 'vision:4b', steps: [
        { ...plan.steps[0]!, repetitions: 1 },
        { ...plan.steps[0]!, protocol: 'arrows', repetitions: 3 },
      ],
    };
    const onRunFixtures = vi.fn(async (batch: { cases: { id: string }[]; repetitions: number }) => {
      events.push(batch.cases[0]?.id ?? '');
      return { cases: batch.cases.map(({ id }) => ({
        caseId: id, experiments: Array.from({ length: batch.repetitions }, () => ({ status: 'success' })),
      })) } as unknown as ReturnType<typeof buildScientificDiagramFixtureReport>;
    });
    const onAutoEvaluationFinished = vi.fn(async (completed: RadarMissingTestRequest) => {
      events.push('verification');
      expect(completed.modelId).toBe('vision:4b');
      return 'Batteries exécutées · radar encore incomplet : 7/9 caractéristiques mesurées.';
    });
    await act(async () => root.render(createElement(ScientificDiagramProtocolPanel, {
      selectedProfiles: [profile], busy: false, progress: '',
      onPrepareImages: vi.fn(async (files: File[]) => files.map((file) => ({
        fileName: file.name, base64: 'ZmFrZQ==', mimeType: file.type,
      }))),
      onRun: vi.fn(), onRunFixtures, onRunSensitivity: vi.fn(), onRunBlindGraph: vi.fn(),
      onStop: vi.fn(), report: null, fixtureReport: null, sensitivityReport: null, blindGraphReport: null,
      onClearReport: vi.fn(), onClearFixtureReport: vi.fn(), onClearSensitivityReport: vi.fn(),
      onClearBlindGraphReport: vi.fn(), autoRequest: request,
      onAutoRequestConsumed: vi.fn(), onAutoEvaluationFinished,
    })));
    await vi.waitFor(() => expect(onAutoEvaluationFinished).toHaveBeenCalledOnce());
    expect(onRunFixtures).toHaveBeenCalledTimes(2);
    expect(onRunFixtures.mock.calls[0]![0].cases.map((item) => item.id)).toEqual(['A', 'B', 'C']);
    expect(onRunFixtures.mock.calls[1]![0].cases.map((item) => item.id)).toEqual(['D', 'E']);
    expect(events).toEqual(['A', 'D', 'verification']);
    expect(container.textContent).toContain('radar encore incomplet : 7/9');
    await act(async () => root.unmount());
  });

  it('continues with D/E when A/B/C fails and reports both battery outcomes', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true,
      blob: async () => new Blob(['fixture'], { type: 'image/webp' }),
    })));
    const NativeURL = URL;
    vi.stubGlobal('URL', class extends NativeURL {
      static createObjectURL() { return 'blob:fake-svg'; }
      static revokeObjectURL() {}
    });
    vi.stubGlobal('Image', class {
      src = ''; naturalWidth = 100; naturalHeight = 100;
      async decode() {}
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
      callback(new Blob(['png'], { type: 'image/png' }));
    });

    const events: string[] = [];
    const container = document.createElement('div');
    const root = createRoot(container);
    const failedRequest: RadarMissingTestRequest = {
      ...plan, modelId: 'vision:4b', steps: [
        { ...plan.steps[0]! }, { ...plan.steps[0]!, protocol: 'arrows' },
      ],
    };
    const onRunFixtures = vi.fn(async (batch: { cases: { id: string }[] }) => {
      const id = batch.cases[0]!.id;
      events.push(id);
      return { cases: batch.cases.map((item) => ({
        caseId: item.id, experiments: [{ status: id === 'A' ? 'failed' : 'success' }],
      })) } as unknown as ReturnType<typeof buildScientificDiagramFixtureReport>;
    });
    const finished = vi.fn(async (
      _request: RadarMissingTestRequest,
      results: readonly { protocol: string; complete: boolean }[],
    ) => {
      events.push('verified');
      expect(results).toEqual([
        { protocol: 'reference', complete: false },
        { protocol: 'arrows', complete: true },
      ]);
      return 'Batteries incomplètes : A/B/C · radar encore incomplet : 7/9.';
    });
    await act(async () => root.render(createElement(ScientificDiagramProtocolPanel, {
      selectedProfiles: [profile], busy: false, progress: '',
      onPrepareImages: vi.fn(async (files: File[]) => files.map((file) => ({
        fileName: file.name, base64: 'ZmFrZQ==', mimeType: file.type,
      }))),
      onRun: vi.fn(), onRunFixtures, onRunSensitivity: vi.fn(), onRunBlindGraph: vi.fn(),
      onStop: vi.fn(), report: null, fixtureReport: null, sensitivityReport: null, blindGraphReport: null,
      onClearReport: vi.fn(), onClearFixtureReport: vi.fn(), onClearSensitivityReport: vi.fn(),
      onClearBlindGraphReport: vi.fn(), autoRequest: failedRequest,
      onAutoRequestConsumed: vi.fn(), onAutoEvaluationFinished: finished,
    })));
    await vi.waitFor(() => expect(finished).toHaveBeenCalledOnce());
    expect(events).toEqual(['A', 'D', 'verified']);
    expect(container.textContent).toContain('radar encore incomplet : 7/9');
    await act(async () => root.unmount());
  });

  it('honors a global stop after A/B/C and never starts the next independent battery', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true,
      blob: async () => new Blob(['fixture'], { type: 'image/webp' }),
    })));
    const container = document.createElement('div');
    const root = createRoot(container);
    const onRunFixtures = vi.fn(async (batch: { cases: { id: string }[] }) => ({
      cases: batch.cases.map(({ id }) => ({ caseId: id, experiments: [{ status: 'success' }] })),
    } as unknown as ReturnType<typeof buildScientificDiagramFixtureReport>));
    const finished = vi.fn(async () => '8/8');
    const request: RadarMissingTestRequest = {
      ...plan, steps: [...plan.steps, { ...plan.steps[0]!, protocol: 'arrows' }],
    };
    await act(async () => root.render(createElement(ScientificDiagramProtocolPanel, {
      selectedProfiles: [profile], busy: false, progress: '',
      onPrepareImages: vi.fn(async (files: File[]) => files.map((file) => ({
        fileName: file.name, base64: 'ZmFrZQ==', mimeType: file.type,
      }))),
      onRun: vi.fn(), onRunFixtures, onRunSensitivity: vi.fn(), onRunBlindGraph: vi.fn(),
      onStop: vi.fn(), report: null, fixtureReport: null, sensitivityReport: null, blindGraphReport: null,
      onClearReport: vi.fn(), onClearFixtureReport: vi.fn(), onClearSensitivityReport: vi.fn(),
      onClearBlindGraphReport: vi.fn(), autoRequest: request,
      onAutoRequestConsumed: vi.fn(), onAutoEvaluationFinished: finished,
      onAutoWasStopped: () => true,
    })));
    await vi.waitFor(() => expect(container.textContent).toContain('Campagne interrompue'));
    expect(onRunFixtures).toHaveBeenCalledTimes(1);
    expect(finished).not.toHaveBeenCalled();
    await act(async () => root.unmount());
  });

  it('explains a retired graph request and copies the launch error in one click', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    const invalidProfile: AiModelProfile = {
      ...profile, configuration: { ...profile.configuration, endpoint: 'http://192.168.1.42:11434/api/chat' },
    };
    const invalidRequest: RadarMissingTestRequest = {
      ...plan, id: 123,
      steps: [{ ...plan.steps[0]!, protocol: 'graph', method: 'compare' }],
    };
    const container = document.createElement('div');
    const root = createRoot(container);
    const invoked = vi.fn();
    await act(async () => root.render(createElement(ScientificDiagramProtocolPanel, {
      selectedProfiles: [invalidProfile], busy: false, progress: '', onPrepareImages: vi.fn(),
      onRun: vi.fn(), onRunFixtures: invoked, onRunSensitivity: invoked, onRunBlindGraph: invoked,
      onStop: vi.fn(), report: null, fixtureReport: null, sensitivityReport: null, blindGraphReport: null,
      onClearReport: vi.fn(), onClearFixtureReport: vi.fn(), onClearSensitivityReport: vi.fn(),
      onClearBlindGraphReport: vi.fn(), autoRequest: invalidRequest, onAutoRequestConsumed: vi.fn(),
    })));
    const feedback = container.querySelector('[aria-label="Suivi du lancement depuis le radar"]');
    expect(feedback?.textContent).toContain('Cause :');
    expect(feedback?.textContent).toContain('test historique S0–S5');
    const copy = [...container.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('Copier l’erreur'));
    expect(copy).toBeDefined();
    await act(async () => (copy as HTMLButtonElement).click());
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('test historique S0–S5'));
    expect(feedback?.textContent).toContain('Erreur copiée.');
    expect(invoked).not.toHaveBeenCalled();
    await act(async () => root.unmount());
  });

  it('waits for exact profile selection, never calls a different configured model', async () => {
    const container = document.createElement('div');
    const root = createRoot(container);
    const consumed = vi.fn(), executed = vi.fn();
    const props = {
      selectedProfiles: [], busy: false, progress: '', onPrepareImages: vi.fn(),
      onRun: vi.fn(), onRunFixtures: executed, onRunSensitivity: vi.fn(), onRunBlindGraph: vi.fn(),
      onStop: vi.fn(), report: null, fixtureReport: null, sensitivityReport: null, blindGraphReport: null,
      onClearReport: vi.fn(), onClearFixtureReport: vi.fn(), onClearSensitivityReport: vi.fn(),
      onClearBlindGraphReport: vi.fn(), autoRequest: plan, onAutoRequestConsumed: consumed,
    };
    await act(async () => root.render(createElement(ScientificDiagramProtocolPanel, props)));
    expect(consumed).not.toHaveBeenCalled();
    expect(executed).not.toHaveBeenCalled();
    await act(async () => root.unmount());
  });
});

it('keeps the results anchor and both exports usable while the next run is pending', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const copyFixtureReport = vi.fn(async () => {});
  const downloadFixtureReport = vi.fn();
  const fixtureReport = buildScientificDiagramFixtureReport([], 1, '2026-12-21T12:00:00Z');
  try {
    await act(async () => root.render(createElement(DiagramFixtureResults, {
      fixtureReport, busy: true, fixtureLoading: false, copyFixtureReport, downloadFixtureReport,
    })));
    const region = container.querySelector('#evaluation-diagram-fixture-results');
    expect(region?.textContent).toContain('Rapport partiel');
    const buttons = [...region!.querySelectorAll('button')];
    await act(async () => buttons.find(button => button.textContent?.includes('Copier le rapport'))!.click());
    expect(copyFixtureReport).toHaveBeenCalledTimes(1);
    expect(downloadFixtureReport).not.toHaveBeenCalled();
    await act(async () => buttons.find(button => button.textContent?.includes('Exporter le rapport JSON'))!.click());
    expect(downloadFixtureReport).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
  }
});
