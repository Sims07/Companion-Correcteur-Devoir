import type { SendDiagramTurn, SendZoomDiagramTurn } from '../../shared/ports/diagramTransport.ts';
import type { VisualLogprobProbe } from '../../shared/ports/visualLogprobProbe.ts';
import type { DetectedArrow } from '../../shared/domain/arrowDirections.ts';

export interface ExperimentTransports {
  sendChat: SendDiagramTurn;
  sendZoom: SendZoomDiagramTurn;
  probeLogprobs: VisualLogprobProbe;
  readArrowPixels(url: string, clockwiseDegrees?: number): Promise<{ canvas: HTMLCanvasElement; context: CanvasRenderingContext2D; arrows: DetectedArrow[] }>;
}
