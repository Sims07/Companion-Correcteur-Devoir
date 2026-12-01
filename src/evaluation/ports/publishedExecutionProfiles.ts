import type { ExecutionProfile } from '../../ai-engine/api/profile.ts';

/** The laboratory publishes immutable revisions backed by its own validation evidence. */
export interface PublishedExecutionProfiles {
  publish(revision: string, profile: ExecutionProfile, campaignIds: readonly string[]): Promise<void>;
  subscribe?(listener: () => void): () => void;
  read(revision: string): Promise<ExecutionProfile | undefined>;
}
