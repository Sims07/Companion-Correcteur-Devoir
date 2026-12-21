// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { defaultAiModelConfiguration, type AiModelProfile } from '../../src/shared/domain/aiModelProfiles.ts';
import { createDiagramProtocols } from '../../src/shell/ui/createDiagramProtocols.ts';
import type { LaboratoryProtocol } from '../../src/shell/ui/laboratoryProtocol.ts';
import { useBiologyProtocols } from '../../src/shell/ui/useBiologyProtocols.ts';
import { useLaboratoryReports } from '../../src/shell/ui/useLaboratoryReports.ts';

async function mountProtocols() {
  const root = createRoot(document.createElement('div'));
  const diagramArchive = { save: vi.fn(), list: vi.fn() };
  const profile: AiModelProfile = {
    id: 'local', name: 'Local', mode: 'single', updatedAt: '2026-01-01',
    configuration: { ...defaultAiModelConfiguration, visionModel: 'vision', analysisModel: 'vision', correctionMethod: 'generative' },
  };
  const startModelEvaluation = vi.fn<LaboratoryProtocol['startModelEvaluation']>().mockResolvedValue(undefined);
  const releasePilotModels = vi.fn().mockResolvedValue([]);
  const runtime = {
    busy: false, aiModelProfiles: [profile], selectedEvaluationProfileIds: [profile.id],
    startModelEvaluation, releasePilotModels, evaluationCancelledRef: { current: false },
    evaluationAbortController: { current: null }, pilotMemoryErrorRef: { current: null },
  };
  const setError = vi.fn();
  let biology!: ReturnType<typeof useBiologyProtocols>;
  let diagrams!: ReturnType<typeof createDiagramProtocols>;
  let reports!: ReturnType<typeof useLaboratoryReports>;
  function Harness() {
    reports = useLaboratoryReports(diagramArchive);
    biology = useBiologyProtocols({
      ...runtime, reports, setError, setEvaluationStageMode: vi.fn(), setEvaluationVisualDirect: vi.fn(),
      setEvaluationBiologyScenario: vi.fn(),
      service: { prepareFiles: vi.fn(), checkReady: vi.fn(), createProvider: vi.fn() },
    });
    diagrams = createDiagramProtocols({
      ...runtime, reports, diagramArchive, evaluationVision: {}, radarBatteryRef: { current: null },
      retainDiagramObservability: vi.fn(),
    });
    return null;
  }
  await act(async () => root.render(<Harness />));
  return {
    get biology() { return biology; }, get diagrams() { return diagrams; }, get reports() { return reports; },
    startModelEvaluation, releasePilotModels, diagramArchive, unmount: () => act(() => root.unmount()),
  };
}

describe('laboratory protocols', () => {
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('requires images for vision, then runs the three analysis cases without images', async () => {
    const lab = await mountProtocols();
    try {
      await act(() => lab.biology.preparePilotProtocol());
      await act(() => lab.biology.runPilotProtocol('vision'));
      expect(lab.startModelEvaluation).not.toHaveBeenCalled();
      expect(lab.reports.pilotMessage).toContain('photos');
      await act(() => lab.biology.runPilotProtocol('analysis'));
      expect(lab.startModelEvaluation.mock.calls.map(([run]) => [run.pilotCase.id, run.caseImages]))
        .toEqual([['A', []], ['B', []], ['C', []]]);
      expect(lab.reports.pilotBusy).toBe(false);
    } finally { await lab.unmount(); }
  });

  it('shares cancellation with the shell and stops before the next case', async () => {
    const lab = await mountProtocols();
    try {
      await act(() => lab.biology.preparePilotProtocol());
      lab.startModelEvaluation.mockImplementationOnce(async () => {
        lab.reports.pilotStopRef.current = true;
        return undefined;
      });
      await act(() => lab.biology.runPilotProtocol('analysis'));
      expect(lab.startModelEvaluation).toHaveBeenCalledTimes(1);
      expect(lab.reports.pilotMessage).toContain('interrompu');
      expect(lab.reports.pilotCurrentCase).toBeNull();
    } finally { await lab.unmount(); }
  });

  it('releases the local model on a diagram failure without archiving a false success', async () => {
    const lab = await mountProtocols();
    try {
      lab.startModelEvaluation.mockRejectedValueOnce(new Error('offline'));
      await act(async () => {
        await expect(lab.diagrams.runScientificDiagramFixtures({
          cases: [{ id: 'A', images: [{ base64: 'YQ==', mimeType: 'image/png' }] }],
          repetitions: 3, methodSelection: 'direct-image-generative',
        })).rejects.toThrow('offline');
      });
      expect(lab.startModelEvaluation).toHaveBeenCalledTimes(1);
      expect(lab.releasePilotModels).toHaveBeenCalledWith(expect.objectContaining({ id: 'local' }), 'integrated');
      expect(lab.diagramArchive.save).not.toHaveBeenCalled();
      expect(lab.reports.pilotBusy).toBe(false);
    } finally { await lab.unmount(); }
  });
});
