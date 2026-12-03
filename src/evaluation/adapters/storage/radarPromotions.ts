import { family, fingerprint, promotionIssue, type Promotion } from '../../domain/radarPromotion.ts';
import type { RadarPromotions } from '../../ports/radarPromotions.ts';

const key = 'companion:radar-promotions:v1';
export function radarPromotionStorage(storage: Storage): RadarPromotions {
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
  function select(versions: Promotion[], revision: Promotion, active: boolean) {
    for (const v of versions.filter(v => family(v) === family(revision))) {
      const selected = v.id === revision.id ? active : active ? false : v.active;
      if (v.active !== selected) {
        v.active = selected;
        v.events.push({ at: new Date().toISOString(), active: selected });
      }
    }
  }
  return {
    async history() { return load(); },
    async list() { return load().filter(v => v.active); },
    async version(id) { return load().find(v => v.id === id); },
    promote(candidate) {
      return change(versions => {
        const issue = promotionIssue(candidate);
        if (issue || !candidate.profile) throw new Error(issue);
        const series = versions.filter(v => family(v) === family(candidate));
        let v = series.find(v => fingerprint(v.profile) === fingerprint(candidate.profile));
        if (!v) {
          v = { ...structuredClone(candidate), id: 'radar-'+crypto.randomUUID(), version: series.length+1, active: false,
            profile: structuredClone(candidate.profile), events: [] };
          versions.push(v);
        }
        select(versions,v,true);
        return v;
      });
    },
    activate(id,active) {
      return change(versions => {
        const v = versions.find(item => item.id === id);
        if (!v) throw new Error('Version introuvable.');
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
