import type { AiModelProfile } from '../../../shared/domain/aiModelProfiles.ts';
import type { RadarMissingTestRequest, RadarTestStep } from '../../domain/diagramLabRadarLaunch.ts';
import type { buildBlindVisualObservationReport, BlindGraphPromptVariant } from '../../domain/scientificDiagramBlindGraph.ts';
import type { Rubric } from '../../../correction/api/index.ts';
import type { ImageInput } from '../../../shared/domain/imageInput.ts';
import type { ScientificDiagramFixtureId, buildScientificDiagramFixtureReport } from '../../domain/scientificDiagramFixtures.ts';
import type { DiagramSensitivityCaseId, DiagramSensitivityPromptMode, buildScientificDiagramSensitivityReport } from '../../domain/scientificDiagramSensitivity.ts';
import type {
  DiagramMethodSelection,
  DiagramGold,
  DiagramProtocolCount,
  buildScientificDiagramProtocolReport,
} from '../../domain/scientificDiagramProtocol.ts';

export interface DiagramProtocolRequest {
  rubric: Rubric;
  context: string;
  images: ImageInput[];
  gold: DiagramGold;
  repetitions: DiagramProtocolCount;
  methodSelection: DiagramMethodSelection;
}
type DiagramReport = ReturnType<typeof buildScientificDiagramProtocolReport>;
type FixtureReport = ReturnType<typeof buildScientificDiagramFixtureReport>;
type SensitivityReport = ReturnType<typeof buildScientificDiagramSensitivityReport>;
type BlindGraphReport = ReturnType<typeof buildBlindVisualObservationReport>;

export interface ScientificDiagramProtocolPanelProps {
  selectedProfiles: readonly AiModelProfile[];
  busy: boolean;
  progress: string;
  onPrepareImages: (files: File[]) => Promise<ImageInput[]>;
  onRun: (request: DiagramProtocolRequest) => Promise<DiagramReport>;
  onRunFixtures: (request: {
    cases: Array<{ id: ScientificDiagramFixtureId; images: ImageInput[] }>;
    repetitions: DiagramProtocolCount;
    methodSelection: DiagramMethodSelection;
    resume?: RadarTestStep['resume'];
  }) => Promise<FixtureReport>;
  onRunSensitivity: (request: {
    cases: Array<{ id: DiagramSensitivityCaseId; images: ImageInput[]; promptMode: DiagramSensitivityPromptMode; context: string }>;
    promptModes: DiagramSensitivityPromptMode[];
    repetitions: DiagramProtocolCount;
    methodSelection: DiagramMethodSelection;
  }) => Promise<SensitivityReport>;
  onRunBlindGraph: (request: {
    cases: Array<{ id: DiagramSensitivityCaseId; images: ImageInput[] }>;
    repetitions: DiagramProtocolCount;
    zoomUncertainArrows?: boolean;
    promptVariant?: BlindGraphPromptVariant;
  }) => Promise<BlindGraphReport>;
  onStop: () => void;
  onManageProfiles?: () => void;
  report: DiagramReport | null;
  fixtureReport: FixtureReport | null;
  sensitivityReport: SensitivityReport | null;
  blindGraphReport: BlindGraphReport | null;
  onClearReport: () => void;
  onClearFixtureReport: () => void;
  onClearSensitivityReport: () => void;
  onClearBlindGraphReport: () => void;
  autoRequest?: RadarMissingTestRequest | null;
  onAutoRequestConsumed?: (id: number) => void;
  onOpenRadar?: () => void;
  onAutoBusyChange?: (busy: boolean) => void;
  onLogprobRunChange?: (controller: AbortController, running: boolean) => void;
  onAutoStepChange?: (request: RadarMissingTestRequest, stepIndex: number) => void;
  onAutoEvaluationFinished?: (request: RadarMissingTestRequest, steps: readonly { protocol: RadarTestStep['protocol']; complete: boolean }[]) => Promise<string>;
  onAutoWasStopped?: () => boolean;
}
