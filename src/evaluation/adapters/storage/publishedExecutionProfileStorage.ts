import type { PublishedExecutionProfiles } from '../../ports/publishedExecutionProfiles.ts';

export const PUBLISHED_EXECUTION_PROFILE_PREFIX = 'companion:published-execution-profile:v1:';

/** Both Correction and the Laboratory access published revisions through the read port. */
export function publishedExecutionProfileStorage(storage: Pick<Storage, 'getItem' | 'setItem'>): PublishedExecutionProfiles {
  const key = (revision: string) => PUBLISHED_EXECUTION_PROFILE_PREFIX + encodeURIComponent(revision);
  return {
    async read(revision) {
      const raw = storage.getItem(key(revision));
      return raw ? JSON.parse(raw).profile : undefined;
    },
    async publish(revision, profile, campaignIds) {
      if (!revision.trim() || profile.version !== 1 || !campaignIds.length) throw new Error('Une version et une validation sont nécessaires pour publier ce profil.');
      const next = JSON.stringify({ profile, campaignIds: [...campaignIds] });
      const current = storage.getItem(key(revision));
      if (current && current !== next) throw new Error('Cette version de profil a déjà été publiée.');
      if (!current) storage.setItem(key(revision), next);
    },
  };
}
