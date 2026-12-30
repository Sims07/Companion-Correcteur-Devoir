import type { ScaleJustification } from '../domain/scaleJustification.ts';

export type ScalePdfInput = {
  title: string;
  snapshot: ScaleJustification;
  copies: { id: string; label: string }[];
  mode: 'rubric' | 'copies';
  comparison?: 'initial-final' | 'earliest-final';
};
export type ScalePdfPort = (input: ScalePdfInput, signal: AbortSignal) => Promise<Blob>;
