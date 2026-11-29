import type { ImageInput } from '../domain/imageInput.ts';
import type { LogprobSettings } from './visualLogprobProbe.ts';
import type { LogprobTarget } from '../domain/visualLogprobDecision.ts';

export type VisualChoiceLetter = 'A' | 'B' | 'C' | 'D';
export interface VisualChoiceMeasurement {
  letter: VisualChoiceLetter | null;
  inputTokens?: number;
  outputTokens?: number;
  cachedTokens?: number;
}

type VisualChoiceSettings = Pick<LogprobSettings, 'endpoint'> & Partial<Omit<LogprobSettings, 'endpoint' | 'correctionMethod' | 'apiCompatible'>>
  & { apiCompatible?: boolean; correctionMethod?: string; analysisTemperature?: number; analysisTopP?: number; analysisTopK?: number };

export type VisualChoiceProbe = (settings: VisualChoiceSettings, images: readonly ImageInput[],
  target: LogprobTarget, context: string, signal: AbortSignal) => Promise<VisualChoiceMeasurement>;
