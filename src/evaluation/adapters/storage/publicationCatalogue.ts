import type { PublishedExecutionProfiles } from '../../ports/publishedExecutionProfiles.ts';
import type { RadarPromotions } from '../../ports/radarPromotions.ts';
import type { ExperimentalLabRepository } from '../../ports/experimentalLabRepository.ts';
import { PUBLISHED_EXECUTION_PROFILE_PREFIX } from './publishedExecutionProfileStorage.ts';

/** Read through old stores under their original identifiers. */
export function publicationCatalogue(radar: RadarPromotions, lab: PublishedExecutionProfiles & ExperimentalLabRepository, storage: Storage): PublishedExecutionProfiles {
  return {
    publish: lab.publish,
    async read(id) {
      const v = await radar.version(id);
      return v ? (v.active ? v.profile : undefined) : lab.read(id);
    },
    async list() {
      const [versions,historical] = await Promise.all([radar.history(),lab.revisions()]);
      const migrated = new Set(versions.map(v => v.id));
      const options = new Map<string,string>();
      for (let i=0; i<storage.length; i++) {
        const key = storage.key(i);
        if (!key?.startsWith(PUBLISHED_EXECUTION_PROFILE_PREFIX)) continue;
        const id = decodeURIComponent(key.slice(PUBLISHED_EXECUTION_PROFILE_PREFIX.length));
        const profile = await lab.read(id);
        if (profile) options.set(id,[profile.roles.generation?.model ?? profile.roles.decision?.model,id].join(' · '));
      }
      for (const r of historical) if (r.state === 'published' && !migrated.has(r.id)) options.set(r.id,r.name+' · v'+r.version);
      for (const v of versions.filter(v => v.active)) options.set(v.id,[v.method,v.model,'v'+v.version].join(' · '));
      return [...options].map(([id,label]) => ({id,label}));
    },
    subscribe(listener) {
      const unsubscribe = radar.subscribe(listener);
      const legacy = lab.subscribe?.(listener);
      return () => { unsubscribe(); legacy?.(); };
    },
  };
}
