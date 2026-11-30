import { parseModelJson } from './modelJson.ts';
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

const inspectionTextFields = ['detail', 'reason', 'zone', 'verify'] as const;
const inspectionProperties = {
  kind: { type: 'string', const: 'visual' },
  ...Object.fromEntries(inspectionTextFields.map(key => [key, { type: 'string', pattern: '\\S' }])),
};
const inspectionRequired = ['kind', ...inspectionTextFields];

export function withVisualInspectionSchema(schema: unknown): unknown {
  if (!schema || typeof schema !== 'object' || !('properties' in schema)) return schema;
  return {
    ...schema,
    properties: {
      ...(schema.properties as Record<string, unknown>),
      inspection: {
        type: 'object', additionalProperties: false, required: inspectionRequired, properties: inspectionProperties,
      },
    },
  };
}

export function requestedInspection(text: string) {
  try {
    // Only the caller can establish that the provider completed this turn.
    const { inspection } = parseModelJson(text, () => {}) as { inspection?: Record<string, unknown> };
    if (inspection?.kind !== 'visual' || Object.keys(inspection).length !== inspectionRequired.length
      || !inspectionTextFields.every(key => typeof inspection[key] === 'string' && /\S/.test(inspection[key]))) return undefined;
    return { detail: String(inspection.detail), reason: String(inspection.reason), zone: String(inspection.zone), verify: String(inspection.verify) };
  } catch { return undefined; }
}

export function inspectionQuestion(text: string): boolean {
  try {
    const { criteria } = JSON.parse(text) as { criteria: Record<string, { questionForTeacher?: unknown }> };
    const values = Object.values(criteria);
    return values.length > 0 && values.every(criterion =>
      typeof criterion.questionForTeacher === 'string' && criterion.questionForTeacher.trim().length > 0);
  } catch { return false; }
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
