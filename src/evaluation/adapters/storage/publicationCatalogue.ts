import type { PublishedExecutionProfiles } from '../../ports/publishedExecutionProfiles.ts';
import type { RadarPromotions } from '../../ports/radarPromotions.ts';
import type { ExperimentalLabRepository } from '../../ports/experimentalLabRepository.ts';
import { PUBLISHED_EXECUTION_PROFILE_PREFIX } from './publishedExecutionProfileStorage.ts';

/** Read through old stores under their original identifiers. */
export function publicationCatalogue(radar: RadarPromotions, lab: PublishedExecutionProfiles & ExperimentalLabRepository, storage: Storage): PublishedExecutionProfiles {
  const usable = (v: Awaited<ReturnType<RadarPromotions['version']>>) => v && (v.active || v.withdrawn === false);
  const describe = (v: NonNullable<Awaited<ReturnType<RadarPromotions['version']>>>) => ({
    revision: v.id, profile: v.profile, label: [v.method, v.model, 'v'+v.version, ...(v.configurationId ? ['Configuration directe'] : [])].join(' · '),
    promotedAt: v.events.find(event => event.active)?.at ?? v.date,
  });
  const result: PublishedExecutionProfiles = {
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
      for (const v of versions.filter(v => v.active)) options.set(v.id,describe(v).label);
      return [...options].map(([id,label]) => ({id,label}));
    },
    async readUsable(id) {
      const current = await radar.version(id);
      if (current) return usable(current) ? describe(current) : undefined;
      const profile = await lab.read(id);
      return profile ? { revision: id, profile } : undefined;
    },
    async methods() {
      const [versions, rows] = await Promise.all([radar.history(), result.list!()]);
      const methods = versions.filter(usable).map(describe);
      const known = new Set(versions.map(v => v.id));
      for (const row of rows) {
        if (known.has(row.id)) continue;
        const method = await result.readUsable!(row.id);
        if (method) methods.push({ revision: method.revision, profile: method.profile, label: row.label, promotedAt: '' });
      }
      return methods;
    },
    subscribe(listener) {
      const unsubscribe = radar.subscribe(listener);
      const legacy = lab.subscribe?.(listener);
      return () => { unsubscribe(); legacy?.(); };
    },
  };
  return result;
}
