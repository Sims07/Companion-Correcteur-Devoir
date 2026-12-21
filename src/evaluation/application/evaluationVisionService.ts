import type { EvaluationVisionGateway } from '../ports/evaluationVision.ts';

export function createEvaluationVisionService(gateway: EvaluationVisionGateway): EvaluationVisionGateway {
  return {
    ...(gateway.extractBlindDiagramGraph ? { extractBlindDiagramGraph: (endpoint: string, model: string, image: import('../../shared/domain/imageInput.ts').ImageInput, signal?: AbortSignal, onDiagnostic?: (diagnostic: import('../domain/scientificDiagramBlindGraph.ts').BlindGraphDiagnostic) => void, provider?: { apiCompatible: boolean; apiKey: string; promptVariant?: import('../domain/scientificDiagramBlindGraph.ts').BlindGraphPromptVariant; think?: boolean | string; omitReasoningParameter?: boolean }, zoomUncertainArrows?: boolean) => zoomUncertainArrows === undefined
      ? gateway.extractBlindDiagramGraph!(endpoint, model, image, signal, onDiagnostic, provider)
      : gateway.extractBlindDiagramGraph!(endpoint, model, image, signal, onDiagnostic, provider, zoomUncertainArrows) } : {}),
    ...(gateway.extractBlindDiagramGraphV2 ? { extractBlindDiagramGraphV2: (
      endpoint: string, model: string, image: import('../../shared/domain/imageInput.ts').ImageInput,
      signal?: AbortSignal, provider?: {apiCompatible:boolean;apiKey:string;think?:boolean|string;omitReasoningParameter?:boolean},
    ) => gateway.extractBlindDiagramGraphV2!(endpoint, model, image, signal, provider) } : {}),
  };
}
