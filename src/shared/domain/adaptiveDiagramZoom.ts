import type { ZoomRegion } from '../adapters/image/cropOriginalDiagram.ts';

export interface CopyInspectionBudget { used: number; limit: number }
export interface LeafInspections { used: number; rejected: number; inspected: ZoomRegion[] }
export interface InspectionCheckpoint { copy: CopyInspectionBudget; leaves: Record<string, LeafInspections> }

export interface AdaptiveInspection {
  copy: CopyInspectionBudget;
  id: string;
  enterInspection?: () => Promise<void>;
  rejectionLimit?: number;
  leaf: LeafInspections;
}

export function redundantInspection(a: ZoomRegion, b: ZoomRegion): boolean {
  if (a.page !== b.page) return false;
  const width = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const height = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  const intersection = width * height;
  return intersection / (a.width * a.height + b.width * b.height - intersection) >= 0.85;
}

export function requestedInspection(text: string) {
  try {
    const request = JSON.parse(text)?.inspection;
    if (request?.kind !== 'visual' || !['detail', 'reason', 'zone', 'verify'].every(
      key => typeof request[key] === 'string' && request[key].trim().length > 0)) return undefined;
    return { detail: String(request.detail), reason: String(request.reason), zone: String(request.zone), verify: String(request.verify) };
  } catch { return undefined; }
}

/** Keep only correction fields needed for the before/after comparison. */
export function inspectionVerdict(text: string) {
  try {
    const criteria = JSON.parse(text)?.criteria;
    if (!criteria || typeof criteria !== 'object') return undefined;
    const values = Object.values(criteria) as { confidence?: unknown; points?: unknown; evidence?: unknown; subcriteria?: object }[];
    if (values.length !== 1 || !values[0]) return undefined;
    const criterion = values[0];
    const sub = Object.values(criterion.subcriteria ?? {})[0] ?? criterion;
    if (typeof sub.points !== 'number' || !Number.isFinite(sub.points)) return undefined;
    const confidence = criterion.confidence;
    return { points: sub.points, confidence: confidence === 'high' || confidence === 'medium' || confidence === 'low' ? confidence : null,
      evidence: typeof sub.evidence === 'string' ? sub.evidence : '' };
  } catch { return undefined; }
}
