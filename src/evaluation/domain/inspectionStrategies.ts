import { aiTransport } from '../../shared/domain/lmStudioTransport.ts';

export const inspectionStrategies = {
  'parallel-no-zoom': 'Par sous-critère · sans zoom',
  'parallel-historical-zoom': 'Par sous-critère · zoom historique',
  'parallel-adaptive-zoom': 'Par sous-critère · zoom adaptatif',
} as const;
export type InspectionStrategy = keyof typeof inspectionStrategies;

export function isInspectionStrategy(method: unknown): method is InspectionStrategy {
  return typeof method === 'string' && Object.hasOwn(inspectionStrategies, method);
}

export function supportsInspectionStrategy(method: InspectionStrategy, config: {
  correctionMethod?: string; apiCompatible?: boolean; endpoint?: string;
}): boolean {
  if (config.correctionMethod !== 'generative') return false;
  const transport = aiTransport(config.apiCompatible === true, config.endpoint ?? '');
  return method === 'parallel-no-zoom' || transport === 'lmstudio-chat' || transport === 'lmstudio-responses';
}
