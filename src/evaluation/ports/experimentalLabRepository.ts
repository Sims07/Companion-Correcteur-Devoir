import type { ExperimentalCampaign } from '../application/experimentalCorrection.ts';
import type { ExperimentalRevision, ProfileState } from '../domain/experimentalValidation.ts';

export interface ExperimentalLabRepository {
  campaigns(): Promise<ExperimentalCampaign[]>;
  saveCampaign(campaign: ExperimentalCampaign): Promise<void>;
  revisions(): Promise<ExperimentalRevision[]>;
  createRevision(campaignId: string, name: string, series?: string): Promise<ExperimentalRevision>;
  transition(id: string, state: ProfileState): Promise<ExperimentalRevision>;
}
