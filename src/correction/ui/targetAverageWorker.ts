import { findScenarios, type TargetOptions } from '../domain/targetAverage.ts';
import type { Notebook } from '../domain/voiceNotebook.ts';

self.onmessage = ({ data }: MessageEvent<{ notebook:Notebook; options:TargetOptions }>) => {
  self.postMessage(findScenarios(data.notebook,data.options));
};
