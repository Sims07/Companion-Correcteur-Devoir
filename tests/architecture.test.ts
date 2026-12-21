import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const imports = (text: string) => [...text.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((match) => match[1]);

describe('hexagonal architecture boundaries', () => {
  it('keeps the domain independent from UI, adapters, ports and browser APIs', () => {
    const files = [
      '../src/correction/domain/grading.ts',
      '../src/correction/domain/localCorrection.ts',
      '../src/correction/domain/localMemory.ts',
      '../src/correction/domain/localMemoryContext.ts',
      '../src/correction/domain/rubric.ts',
      '../src/correction/domain/rubricImport.ts',
      '../src/shell/domain/observability.ts',
      '../src/correction/domain/teacherAnnotations.ts',
      '../src/correction/domain/backgroundCorrection.ts',
      '../src/shared/domain/imageInput.ts',
      '../src/correction/domain/scientificDiagram.ts',
      '../src/correction/domain/scientificPageClassification.ts',
    ];
    for (const file of files) {
      const text = source(file);
      expect(imports(text).some((path) => /(^|\/)(ui|adapters|ports|application)\//.test(path)), file).toBe(false);
      expect(text, file).not.toMatch(/\b(window|document|indexedDB|IDBDatabase)\b/);
    }
  });

  it('keeps application use cases and queue helpers dependent only on domain and ports', () => {
    const queueHelpers = ['./backgroundProposal.ts', './subjectReadingCache.ts', './processBackgroundCopy.ts', './backgroundRetry.ts', './modelInactivity.ts'];
    for (const file of ['../src/correction/application/localCorrectionService.ts', '../src/correction/application/correctionWorkspaceService.ts', '../src/evaluation/application/modelEvaluationService.ts', '../src/correction/application/scientificDiagramAnalysisService.ts', '../src/correction/application/backgroundCorrectionService.ts',
      ...queueHelpers.map(path => '../src/correction/application/' + path.slice(2))]) {
      const text = source(file);
      expect(imports(text).every((path) => /^(?:\.\.\/)+(?:shared\/|correction\/|evaluation\/)?(?:domain|ports)\//.test(path)
        || (file.endsWith('/backgroundCorrectionService.ts') && queueHelpers.includes(path))
        || (file.endsWith('/processBackgroundCopy.ts') && ['./backgroundProposal.ts', './subjectReadingCache.ts', './modelInactivity.ts', './directScientificDiagramCorrection.ts'].includes(path))), file).toBe(true);
      expect(text, file).not.toMatch(/\b(window|document|indexedDB|React)\b/);
    }
  });

  it('prevents UI components from importing concrete adapters', () => {
    for (const file of ['../src/shell/ui/App.tsx', '../src/correction/ui/LocalMemoryCompanion.tsx']) {
      expect(imports(source(file)).some((path) => path.includes('/adapters/')), file).toBe(false);
    }
  });

  it('keeps adapters independent from UI and application implementation', () => {
    for (const file of [
      '../src/shared/adapters/storage/indexedDbMemory.ts',
      '../src/correction/adapters/ai/localMemoryFetchBridge.ts',
      '../src/correction/adapters/ai/openAiScientificDiagramAnalyzer.ts',
    ]) {
      expect(imports(source(file)).some((path) => /(^|\/)ui\//.test(path)), file).toBe(false);
      expect(imports(source(file)).some((path) => /(^|\/)application\//.test(path)), file).toBe(false);
    }
  });

  it('exposes image-based rubric extraction through the grading port rather than UI adapter imports', () => {
    const port = source('../src/correction/ports/correctionWorkspace.ts');
    expect(port).toContain('importRubricImage(images: ImageInput[], settings: GradingModelSettings, onProgress?');
    expect(port).toContain('signal?: AbortSignal');
    const service = source('../src/correction/application/correctionWorkspaceService.ts');
    expect(service).toContain('gateway.importRubricImage(images, settings, onProgress, signal)');
  });

  it('wires blind diagram extraction through the gateway port and composition root', () => {
    const port = source('../src/evaluation/ports/evaluationVision.ts');
    const service = source('../src/evaluation/application/evaluationVisionService.ts');
    const app = source('../src/shell/ui/App.tsx');
    const entrypoint = source('../src/main.tsx');
    expect(port).toContain('extractBlindDiagramGraph?(');
    expect(service).toContain('gateway.extractBlindDiagramGraph!');
    expect(service).toContain('gateway.extractBlindDiagramGraph!(endpoint, model, image, signal, onDiagnostic, provider)');
    const diagrams = source('../src/shell/ui/createDiagramProtocols.ts');
    expect(app).toContain('useLaboratoryCampaigns({');
    expect(source('../src/shell/ui/laboratory/useLaboratoryCampaigns.ts')).toContain('createDiagramProtocols({');
    expect(diagrams).toContain('evaluationVision.extractBlindDiagramGraph(');
    expect(imports(diagrams).some((path) => path.includes('/adapters/'))).toBe(false);
    expect(imports(app).some((path) => path.includes('/adapters/'))).toBe(false);
    expect(entrypoint).toContain('extractBlindDiagramGraph: (endpoint, model, image, signal, onDiagnostic, provider, zoomUncertainArrows)');
    expect(entrypoint).toContain('extractBlindVisualGraph({ endpoint, model, image, signal, onDiagnostic, ...provider, zoomUncertainArrows })');
  });

  it('keeps the scientific diagram analysis port independent from adapters', () => {
    const port = source('../src/correction/ports/scientificDiagramAnalysis.ts');
    expect(imports(port).some((path) => path.includes('/adapters/'))).toBe(false);
    expect(imports(source('../src/correction/application/scientificDiagramAnalysisService.ts')).some((path) => path.includes('/adapters/'))).toBe(false);
  });

  it('resolves network fetch lazily and installs the inspector before application adapters are created', () => {
    const networkAdapters = [
      '../src/correction/adapters/ai/openAiScientificDiagramAnalyzer.ts',
      '../src/shared/adapters/ai/openAiCompatibleTransport.ts',
      '../src/correction/adapters/ai/gradingProvider.ts',
      '../src/shared/adapters/ai/compatibleModelDiscovery.ts',
    ];
    for (const file of networkAdapters) {
      const text = source(file);
      expect(text, file).toContain('currentFetch');
      expect(text, file).not.toContain('fetchImpl: typeof fetch = fetch');
      expect(text, file).not.toContain('requestFetch: typeof fetch = fetch');
    }
    const entrypoint = source('../src/main.tsx');
    expect(entrypoint.startsWith("import './instrumentation.ts';")).toBe(true);
    expect(source('../src/instrumentation.ts')).toContain('initializeNetworkCapture();');
  });

  it('keeps readable intents on every grading network phase', () => {
    const adapters = ['gradingProvider', 'modelReadiness', 'rubricImportTransport', 'gradingStream', 'readSubmission', 'gradeCriteria', 'arbitrateGrades']
      .map(name => source(`../src/correction/adapters/ai/${name}.ts`)).join('\n');
    for (const intent of [
      'Vérifier la disponibilité du modèle', 'Vérifier la disponibilité du serveur', 'Lire et transcrire une page de copie',
      'Analyser le critère', 'Arbitrer les désaccords entre modèles', 'Lire et transcrire une page du barème',
      'Structurer le barème transcrit',
    ]) expect(adapters).toContain(intent);
    const diagrams = source('../src/correction/adapters/ai/openAiScientificDiagramAnalyzer.ts');
    expect(diagrams).toContain('Classer la page ${pageNumber} pour la détection des schémas');
    // The text-generation instructions now live in the dedicated prompt catalog.
    // Keep the network intent test separate from the prompt ownership test.
    expect(diagrams).toContain('Analyser les schémas scientifiques');
    const diagramPrompts = source('../src/correction/adapters/ai/prompts/scientificDiagramPrompts.ts');
    expect(diagramPrompts).toContain('Analyser les schémas de la page ${pageNumber}');
    expect(diagramPrompts).toContain('Réparer la réponse d’analyse des schémas');
  });
  it('uses main as the composition root for concrete dependencies', () => {
    const text = source('../src/main.tsx');
    expect(text).toContain('new IndexedDbLocalCorrectionRepository()');
    expect(text).toContain('new IndexedDbModelEvaluationRepository()');
    expect(text).toContain('new IndexedDbDiagramLabArchiveRepository()');
    expect(text).toContain('diagramLabArchive={diagramLabArchive}');
    expect(text).toContain('new IndexedDbBackgroundCorrectionRepository()');
    expect(text).toContain('createBackgroundCorrectionService');
    expect(text).toContain('backgroundCorrectionService={backgroundCorrectionService}');
    expect(text).toContain('createModelEvaluationService');
    expect(text).toContain('createLocalCorrectionService(localCorrectionRepository)');
    expect(text).toContain('service={localCorrectionService}');
    expect(text).toContain('service={correctionWorkspaceService}');
  });
});

describe('composition of the teacher and laboratory workspaces', () => {
  it('keeps App confined to composition, with no I/O, persistence or asynchronous workflows', () => {
    const shell = source('../src/shell/ui/App.tsx');
    expect(shell.split('\n').length).toBeLessThanOrEqual(500);
    expect(shell).not.toMatch(/\b(?:fetch|useEffect|useState|useRef|indexedDB|localStorage|sessionStorage|async|await)\b/);
    expect(imports(shell).some(path => path.includes('/adapters/'))).toBe(false);
    for (const screen of ['LaboratoryConfiguration', 'EvaluationResults', 'RadarWorkspace']) {
      expect(shell).toContain("lazy(() => import('./laboratory/" + screen + ".tsx')");
    }
  });

  it('keeps long-running actions outside the route components and free of React dependencies', () => {
    for (const path of ['grading/createGradingSession', 'grading/createRegrading', 'series/createSeriesIntake',
      'laboratory/createModelEvaluation', 'review/createReviewFinalization', 'assignments/createAssignmentLifecycle']) {
      const code = source('../src/shell/ui/' + path + '.ts');
      expect(imports(code).some(name => name === 'react' || name.includes('/adapters/')), path).toBe(false);
      expect(code, path).not.toMatch(/\b(?:useState|useEffect|useMemo|useRef)\(/);
      expect(source('../src/shell/ui/App.tsx')).toContain("from './" + path + ".ts'");
    }
  });
});

it('keeps native model management and inference routes out of AI adapters', () => {
  const adapters = import.meta.glob('../src/*/adapters/ai/**/*.ts', { eager: true, query: '?raw', import: 'default' });
  expect(Object.keys(adapters).length).toBeGreaterThan(10);
  for (const [file, code] of Object.entries(adapters)) {
    expect(code, file).not.toMatch(/\/api\/(?:tags|show|ps|generate|chat)\b|:11434\b/);
  }
});

it('reserves the retired transport name for shared persistent keys', () => {
  const sources = import.meta.glob('../src/**/*.{ts,tsx}', { eager: true, query: '?raw', import: 'default' });
  expect(Object.keys(sources).length).toBeGreaterThan(100);
  for (const [path, source] of Object.entries(sources)) {
    expect(String(source).replace(/companion-correcteur:ollama-(configuration|profiles):v1/g, ''), path).not.toMatch(/ollama/i);
  }
});

it('keeps the main orchestrators small and workflow code outside the diagram panel', () => {
  const components = '../src/evaluation/ui/components/';
  const panel = source(components + 'ScientificDiagramProtocolPanel.tsx');
  for (const [file, text] of Object.entries({
    panel,
    grading: source('../src/correction/adapters/ai/gradingProvider.ts'),
    queue: source('../src/correction/application/backgroundCorrectionService.ts'),
    copy: source('../src/correction/application/processBackgroundCopy.ts'),
    batteries: source(components + 'useDiagramBatteries.ts'),
  })) expect(text.trimEnd().split('\n').length, file).toBeLessThanOrEqual(500);
  expect(panel).not.toMatch(/\bfetch\(|\buseEffect\(|await onRun(?:Fixtures|Sensitivity|BlindGraph)\(/);
  for (const name of ['DiagramConcurrencyPanel.tsx', 'SavedDiagramEvaluation.tsx', 'ScientificDiagramLabHistory.tsx']) {
    expect(imports(source(components + name))).not.toContain('./ScientificDiagramProtocolPanel.tsx');
  }
  expect(imports(source(components + 'diagramFixtureImages.ts'))).not.toContain('react');
  expect(source(components + 'DiagramFixtureResults.tsx')).not.toMatch(/\b(?:fetch|useEffect|useState)\(/);
});
