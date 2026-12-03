import type { ExecutionProfile, PublishedMethod } from '../../ai-engine/api/profile.ts';

/** The laboratory publishes immutable revisions backed by its own validation evidence. */
export interface PublishedExecutionProfiles {
  publish(revision: string, profile: ExecutionProfile, campaignIds: readonly string[]): Promise<void>;
  list?(): Promise<Array<{ id: string; label: string }>>;
  /** Available methods; a superseded revision remains usable for a local rollback. */
  methods?(): Promise<PublishedMethod[]>;
  readUsable?(id: string): Promise<PublishedMethod | undefined>;
  subscribe?(listener: () => void): () => void;
  read(revision: string): Promise<ExecutionProfile | undefined>;
}
