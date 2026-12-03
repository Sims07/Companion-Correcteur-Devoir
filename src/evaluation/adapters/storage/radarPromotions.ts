import type { ExperimentalLabRepository } from '../../ports/experimentalLabRepository.ts';
import { experimentalPromotion, family, fingerprint, promotionIssue, type Promotion } from '../../domain/radarPromotion.ts';
import type { RadarPromotions } from '../../ports/radarPromotions.ts';

const key = 'companion:radar-promotions:v1';
export function radarPromotionStorage(storage: Storage, legacy?: ExperimentalLabRepository): RadarPromotions {
  const listeners = new Set<() => void>();
  const load = (): Promotion[] => JSON.parse(storage.getItem(key) ?? '[]');
  function change<T>(work: (versions: Promotion[]) => T) {
    return navigator.locks.request(key, () => {
      const versions = load();
      const result = work(versions);
      storage.setItem(key,JSON.stringify(versions));
      listeners.forEach(f => f());
      return result;
    });
  }
  // Copy previously published revisions once, retaining identifiers and revocations.
  // Source campaigns, drafts and expert settings are left in their existing stores.
  let migration: Promise<void> | undefined;
  function ready() {
    if (!legacy) return Promise.resolve();
    migration ??= (async () => {
      const revisions = (await legacy.revisions()).filter(r => ['published','revoked'].includes(r.state));
      const known = new Set(load().map(v => v.id));
      const missing = revisions.filter(r => !known.has(r.id));
      if (!missing.length) return;
      const campaigns = new Map((await legacy.campaigns()).map(c => [c.id,c]));
      await change(versions => {
        for (const r of missing) {
          const campaign = campaigns.get(r.campaignId);
          if (!campaign || versions.some(v => v.id === r.id)) continue;
          versions.push({ ...experimentalPromotion(campaign), legacySeries: r.series, method: r.name, profile: r.profile, id: r.id,
            version: r.version, active: r.state === 'published', events: r.events
              .filter(e => e.state === 'published' || e.state === 'revoked').map(e => ({at:e.at,active:e.state === 'published'})) });
        }
      });
    })().catch(error => { migration = undefined; throw error; });
    return migration;
  }
  function select(versions: Promotion[], revision: Promotion, active: boolean) {
    for (const v of versions.filter(v => family(v) === family(revision))) {
      const selected = v.id === revision.id ? active : active ? false : v.active;
      if (v.active !== selected) {
        if (active && v.id !== revision.id) v.withdrawn = false;
        v.active = selected;
        v.events.push({ at: new Date().toISOString(), active: selected });
      }
    }
  }
  return {
    async history() { await ready(); return load(); },
    async list() { await ready(); return load().filter(v => v.active); },
    async version(id) { await ready(); return load().find(v => v.id === id); },
    async promote(candidate) {
      candidate = structuredClone(candidate);
      await ready();
      return change(versions => {
        const issue = promotionIssue(candidate);
        if (issue || !candidate.profile) throw new Error(issue);
        const series = versions.filter(v => family(v) === family(candidate));
        let v = series.find(v => fingerprint(v.profile) === fingerprint(candidate.profile));
        if (!v) {
          const { configurationId, campaign, date, model, method, category, score, runs, errors, meanMs, instability, repeatSpread, warnings } = candidate;
          v = { ...(configurationId && { configurationId }), campaign, date, model, method, category, score, runs, errors, meanMs, instability, repeatSpread, warnings: [...warnings], id: (configurationId ? 'configuration-' : 'radar-') + crypto.randomUUID(), version: Math.max(0,...series.map(v => v.version))+1, active: false, withdrawn: false,
            profile: structuredClone(candidate.profile), events: [] };
          versions.push(v);
        }
        v.withdrawn = false;
        select(versions,v,true);
        return v;
      });
    },
    async activate(id,active) {
      await ready();
      return change(versions => {
        const v = versions.find(item => item.id === id);
        if (!v) throw new Error('Version introuvable.');
        v.withdrawn = !active;
        select(versions,v,active);
      });
    },
    subscribe(f) {
      const changed = (event: StorageEvent) => { if (!event.key || event.key === key) f(); };
      listeners.add(f);
      window.addEventListener('storage',changed);
      return () => { listeners.delete(f); window.removeEventListener('storage',changed); };
    },
  };
}
