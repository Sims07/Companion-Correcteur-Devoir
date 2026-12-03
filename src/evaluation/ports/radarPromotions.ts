import type { Candidate, Promotion } from '../domain/radarPromotion.ts';
export interface RadarPromotions {
  history(): Promise<Promotion[]>;
  list(): Promise<Promotion[]>;
  version(id: string): Promise<Promotion | undefined>;
  promote(candidate: Candidate): Promise<Promotion>;
  activate(id: string, active: boolean): Promise<void>;
  subscribe(listener: () => void): () => void;
}
