import { requestToPromise, transactionToPromise } from '../../../shared/adapters/storage/indexedDbMemory.ts';
import type { ExperimentalCampaign } from '../../application/experimentalCorrection.ts';
import { advanceRevision, validationThresholds, type ExperimentalRevision } from '../../domain/experimentalValidation.ts';
import type { ExperimentalLabRepository } from '../../ports/experimentalLabRepository.ts';
import type { PublishedExecutionProfiles } from '../../ports/publishedExecutionProfiles.ts';

const EXPERIMENT_CAMPAIGN_STORE = 'campaigns';
const EXPERIMENT_REVISION_STORE = 'revisions';

function openLabDatabase(): Promise<IDBDatabase> {
  const request = indexedDB.open('companion-laboratory', 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore(EXPERIMENT_CAMPAIGN_STORE, { keyPath: 'id' });
    request.result.createObjectStore(EXPERIMENT_REVISION_STORE, { keyPath: 'id' });
  };
  return requestToPromise(request);
}

async function transaction<T>(names: string[], mode: IDBTransactionMode, work: (tx: IDBTransaction) => Promise<T>): Promise<T> {
  const db = await openLabDatabase();
  try {
    const tx = db.transaction(names, mode);
    const completion = transactionToPromise(tx);
    // Attach both handlers immediately, including when a request fails before work resolves.
    const [result] = await Promise.all([work(tx), completion]);
    return result;
  } finally { db.close(); }
}

function all<T>(store: string): Promise<T[]> {
  return transaction([store], 'readonly', tx => requestToPromise(tx.objectStore(store).getAll()));
}

export function experimentalLabRepository(legacy: PublishedExecutionProfiles): ExperimentalLabRepository & PublishedExecutionProfiles {
  const listeners = new Set<() => void>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    campaigns: () => all<ExperimentalCampaign>(EXPERIMENT_CAMPAIGN_STORE),
    async saveCampaign(campaign) {
      // Keep measurements and grading results separately from credentials and images.
      // Raw provider output is available in the session export and network inspector.
      const saved = { ...campaign, trials: campaign.trials.map(trial => ({
        ...trial,
        responses: trial.responses.map(round => ({ ...round, error: round.error ? 'Échec de l’appel' : undefined })),
        errorMessage: trial.errorMessage ? 'Échec de la correction' : undefined,
        diagnostics: trial.diagnostics.map(({ raw: _raw, requestMetadata, requestPayload: _payload, requestPrompt: _prompt, error, ...metrics }) => ({
          ...metrics, raw: '', error: error ? 'Échec de l’appel' : undefined,
          requestMetadata: requestMetadata && { ...requestMetadata, endpoint: undefined },
        })),
      })) };
      await transaction([EXPERIMENT_CAMPAIGN_STORE], 'readwrite',
        tx => requestToPromise(tx.objectStore(EXPERIMENT_CAMPAIGN_STORE).add(saved)));
    },
    revisions: () => all<ExperimentalRevision>(EXPERIMENT_REVISION_STORE),
    async createRevision(campaignId, name, series) {
      if (!name.trim()) throw new Error('Nommez le profil.');
      return transaction([EXPERIMENT_CAMPAIGN_STORE, EXPERIMENT_REVISION_STORE], 'readwrite', async tx => {
        const revisionStore = tx.objectStore(EXPERIMENT_REVISION_STORE);
        const [campaign, revisions] = await Promise.all([
          requestToPromise(tx.objectStore(EXPERIMENT_CAMPAIGN_STORE).get(campaignId)) as Promise<ExperimentalCampaign | undefined>,
          requestToPromise(revisionStore.getAll()) as Promise<ExperimentalRevision[]>,
        ]);
        if (!campaign?.assessment) throw new Error('Une campagne avec des notes de référence est nécessaire.');
        const family = revisions.filter(revision => revision.series === series);
        if (series && (!family.length || family.some(item => item.category !== campaign.category)))
          throw new Error('Cette nouvelle version doit appartenir à la même catégorie.');
        const familyId = series ?? crypto.randomUUID();
        const version = Math.max(0, ...family.map(revision => revision.version)) + 1;
        const revision: ExperimentalRevision = {
          id: familyId + '@' + version, series: familyId, version, name: name.trim(), state: 'draft',
          category: campaign.category, profile: campaign.profile, campaignId: campaign.id,
          evidenceEligible: campaign.assessment.passes && campaign.issues.length === 0,
          metrics: campaign.assessment.metrics, thresholds: validationThresholds,
          compatibility: { transport: campaign.applied.transport, runtime: campaign.runtime + ' · ' + campaign.quantization },
          limitations: 'Résultats limités au corpus et au moteur testés. Les connexions sont configurées dans Correction.',
          events: [{ state: 'draft', at: new Date().toISOString() }],
        };
        await requestToPromise(revisionStore.add(revision));
        return revision;
      });
    },
    async transition(id, state) {
      const updated = await transaction([EXPERIMENT_REVISION_STORE], 'readwrite', async tx => {
        const store = tx.objectStore(EXPERIMENT_REVISION_STORE);
        const current: ExperimentalRevision | undefined = await requestToPromise(store.get(id));
        if (!current) throw new Error('Version de profil introuvable.');
        const next = advanceRevision(current, state);
        await requestToPromise(store.put(next));
        return next;
      });
      listeners.forEach(listener => listener());
      return updated;
    },
    async read(id) {
      // Legacy publications remain usable under their original identifiers.
      if (!/^[-\da-f]{36}@\d+$/.test(id)) return legacy.read(id);
      const revision: ExperimentalRevision | undefined = await transaction([EXPERIMENT_REVISION_STORE], 'readonly',
        tx => requestToPromise(tx.objectStore(EXPERIMENT_REVISION_STORE).get(id)));
      if (!revision) return legacy.read(id);
      return revision.state === 'published' ? revision.profile : undefined;
    },
    publish: legacy.publish,
  };
}
