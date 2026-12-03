// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { radarPromotionStorage } from '../../../src/evaluation/adapters/storage/radarPromotions.ts';
import { publicationCatalogue } from '../../../src/evaluation/adapters/storage/publicationCatalogue.ts';
import type { Candidate } from '../../../src/evaluation/domain/radarPromotion.ts';
import type { ExperimentalLabRepository } from '../../../src/evaluation/ports/experimentalLabRepository.ts';
import type { PublishedExecutionProfiles } from '../../../src/evaluation/ports/publishedExecutionProfiles.ts';

const profile = {version:1,roles:{generation:{connectionId:'primary',model:'test'}},strategy:'generative',fallback:'none',
  concurrency:1,granularity:'criterion',validatedWorkload:'standard',validatedTransport:'ollama',scheduling:'continuous',required:[]} as const;
const c: Candidate = {campaign:'a',date:'2026-12-01',model:'test',method:'standard',category:'standard',score:80,runs:3,errors:0,warnings:[],profile};
const legacy = {revisions:async () => [],read:async () => undefined} as unknown as ExperimentalLabRepository & PublishedExecutionProfiles;
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });
it('restores immutable versions and exposes only active promotions through the public catalogue', async () => {
  vi.stubGlobal('navigator',{locks:{request:async (_:string,fn:()=>unknown) => fn()}});
  const store = radarPromotionStorage(localStorage);
  const a = await store.promote(c);
  expect((await store.promote({...c,campaign:'duplicate'})).id).toBe(a.id);
  const b = await store.promote({...c,campaign:'b',profile:{...profile,parameters:{thinking:true}}});
  expect(b.version).toBe(2);
  const saved = localStorage.getItem('companion:radar-promotions:v1')!;
  localStorage.clear();
  localStorage.setItem('companion:radar-promotions:v1',saved);
  const restored = radarPromotionStorage(localStorage);
  const catalogue = publicationCatalogue(restored,legacy,localStorage);
  expect(await catalogue.read(a.id)).toBeUndefined();
  expect(await catalogue.list?.()).toEqual([{id:b.id,label:'standard · test · v2'}]);
  await restored.activate(a.id,true);
  expect(await catalogue.read(a.id)).toEqual(profile);
  expect((await restored.history()).map(v => v.campaign)).toEqual(['a','b']);
  await restored.activate(a.id,false);
  expect(await restored.list()).toEqual([]);
  await expect(restored.promote({...c,score:null})).rejects.toThrow(/insuffisantes/);
});
it('imports former publications once, preserving historical identifiers and withdrawal after restore', async () => {
  vi.stubGlobal('navigator',{locks:{request:async (_:string,fn:()=>unknown) => fn()}});
  const old = {campaigns:async () => [{id:'old-c',createdAt:'2026-11-30',category:'biology',trials:[{error:false}],
    applied:{analysisModel:'test'},profile,issues:[],assessment:{metrics:{exactness:1}}}],
    revisions:async () => [{id:'old@2',series:'old',campaignId:'old-c',name:'Biologie',version:2,state:'published',profile,
      events:[{state:'published',at:'2026-12-01'}]}],read:async () => profile} as unknown as ExperimentalLabRepository & PublishedExecutionProfiles;
  const store = radarPromotionStorage(localStorage,old);
  expect(await store.list()).toMatchObject([{id:'old@2',version:2,campaign:'old-c'}]);
  await store.activate('old@2',false);
  const reopened = radarPromotionStorage(localStorage,old);
  expect(await reopened.history()).toHaveLength(1);
  expect(await publicationCatalogue(reopened,old,localStorage).read('old@2')).toBeUndefined();
  expect(await publicationCatalogue(reopened,old,localStorage).list?.()).toEqual([]);
});

it('distinguishes a superseded method available for Correction rollback from an explicit withdrawal', async () => {
  vi.stubGlobal('navigator',{locks:{request:async (_:string,fn:()=>unknown) => fn()}});
  const store = radarPromotionStorage(localStorage);
  const a = await store.promote(c);
  const b = await store.promote({...c,campaign:'b',profile:{...profile,parameters:{thinking:true}}});
  const catalogue = publicationCatalogue(store,legacy,localStorage);
  expect(await catalogue.read(a.id)).toBeUndefined();
  expect(await catalogue.readUsable?.(a.id)).toMatchObject({ revision: a.id, profile });
  expect((await catalogue.methods?.())?.map(method => method.revision)).toEqual([a.id,b.id]);
  await store.activate(a.id,false);
  expect(await catalogue.readUsable?.(a.id)).toBeUndefined();
  expect((await catalogue.methods?.())?.map(method => method.revision)).toEqual([b.id]);
  await store.activate(a.id,true);
  expect((await catalogue.methods?.())?.map(method => method.revision)).toEqual([a.id,b.id]);
});

it('publishes a standalone configuration without inventing evidence or changing an assigned snapshot', async () => {
  vi.stubGlobal('navigator',{locks:{request:async (_:string,fn:()=>unknown) => fn()}});
  const store = radarPromotionStorage(localStorage);
  const measured = await store.promote(c);
  const source = { ...c, configurationId: 'saved-config', campaign: '', score: null, runs: 0 };
  const draft = { ...source, profile: { ...profile, parameters: { temperature: .21 } } };
  const first = await store.promote(draft);
  expect(first).toMatchObject({ version: 1, configurationId: 'saved-config', score: null, runs: 0 });
  expect(first.id).not.toBe(measured.id);
  draft.profile.parameters.temperature = .62;
  const second = await store.promote(draft);
  expect(second).toMatchObject({ version: 2, profile: { parameters: { temperature: .62 } } });
  expect((await store.promote(draft)).id).toBe(second.id);
  const reopened = radarPromotionStorage(localStorage);
  const catalogue = publicationCatalogue(reopened, legacy, localStorage);
  expect(await catalogue.readUsable?.(first.id)).toMatchObject({ label: expect.stringContaining('Configuration directe'), profile: { parameters: { temperature: .21 } } });
  expect(await catalogue.read(measured.id)).toEqual(profile);
  expect(await catalogue.readUsable?.(second.id)).toMatchObject({ profile: { parameters: { temperature: .62 } } });
  await expect(store.promote({ ...draft, score: 90 })).rejects.toThrow();
  await expect(store.promote({ ...draft, category: 'mixed' })).rejects.toThrow();
});
