import type { ExecutionProfile } from '../../ai-engine/api/profile.ts';

/** Adoption is a local decision. Keep the exact revision with the operational snapshot. */
export interface OperationalExecutionProfileStore {
  read(): Promise<{ revision: string; profile: ExecutionProfile } | undefined>;
  adopt(revision: string, profile: ExecutionProfile): Promise<void>;
}
