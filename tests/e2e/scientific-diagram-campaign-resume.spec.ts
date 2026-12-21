import { completionFixture } from './helpers/chatCompletions.ts';
import { expect, test } from '@playwright/test';
import { summarizeDiagramLabReport } from '../../src/evaluation/domain/diagramLabHistory.ts';
import { buildScientificDiagramFixtureReport, SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC } from '../../src/evaluation/domain/scientificDiagramFixtures.ts';
import { radarExecutionFingerprint, resumeFingerprintKey } from '../../src/evaluation/domain/radarCampaignResume.ts';
import { defaultAiModelConfiguration } from '../../src/shared/domain/aiModelProfiles.ts';

test('resumes only a failed radar passage after reload when the saved configuration still matches', async ({ page }) => {
  const configuration = { ...defaultAiModelConfiguration, endpoint: 'http://localhost:1234/v1/chat/completions', apiCompatible: true,
    analysisModel: 'qwen3.5:4b', visionModel: '', correctionMethod: 'generative' as const,
    criterionByCriterion: false, analysisThinking: false };
  const profile = { id: 'qwen-resume', name: 'Qwen reprise', mode: 'single', updatedAt: '2026-11-28T10:00:00Z', configuration };
  const createdAt = '2026-11-28T10:00:00.000Z';
  const report = buildScientificDiagramFixtureReport([], 3, createdAt) as ReturnType<typeof buildScientificDiagramFixtureReport> & {
    resumeFingerprints?: Record<string, string>;
    resumeScope?: { protocol: 'reference'; methodSelection: string; caseIds: string[]; plannedRepetitions: number };
  };
  for (const item of report.cases) if (['A', 'B', 'C'].includes(item.caseId)) {
    item.experiments = [1, 2, 3].map(repetition => ({
      repetition, profileId: profile.id, profileName: profile.name, model: configuration.analysisModel,
      method: 'direct-image-generative', status: item.caseId === 'A' && repetition === 1 ? 'failed' : 'success',
      durationMs: 1000, clientDurationMs: 1000, providerDurationMs: null, readingMs: 0, analysisMs: 1000,
      tokens: null, score: item.caseId === 'A' && repetition === 1 ? null : 10,
      scoreStatus: item.caseId === 'A' && repetition === 1 ? 'execution-failed' : 'scored',
      failureCategory: item.caseId === 'A' && repetition === 1 ? 'connection' : null,
      observations: [], diagnostics: { analysisCalls: 1 }, thinkingRequested: false, thinkingSetting: false,
      thinkingObserved: false, error: item.caseId === 'A' && repetition === 1 ? 'Échec' : null,
    })) as unknown as typeof item.experiments;
  }
  const resumeFingerprint = await radarExecutionFingerprint({ configuration, protocol: 'reference',
    method: 'direct-image-generative', plannedRepetitions: 3, caseIds: ['A', 'B', 'C'],
    rubric: SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC, protocolId: report.protocolId });
  report.resumeFingerprints = resumeFingerprint ? { [resumeFingerprintKey(profile.id, 'direct-image-generative')]: resumeFingerprint } : {};
  report.resumeScope = { protocol: 'reference', methodSelection: 'direct-image-generative', caseIds: ['A', 'B', 'C'], plannedRepetitions: 3 };
  const archiveEntry = summarizeDiagramLabReport(report, 'finished');
  let generationRequests = 0;
  await page.addInitScript((savedProfile) => {
    localStorage.setItem('companion-correcteur:ollama-profiles:v1', JSON.stringify([savedProfile]));
  }, profile);
  await page.route('http://localhost:1234/**', async rawRoute => {
  const route = completionFixture(rawRoute);
  if (new URL(route.request().url()).pathname === '/v1/models') return route.fulfill({ json: { data: [] } });
    const path = new URL(route.request().url()).pathname;
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (path === '/api/tags') return route.fulfill({ headers, json: { models: [{ name: configuration.analysisModel }] } });
    if (path === '/api/show' || path === '/api/ps') return route.fulfill({ headers, json: { models: [] } });
    if (path === '/v1/chat/completions') {
      generationRequests += 1;
      const criteria = Object.fromEntries(SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC.criteria.map(criterion => [criterion.id, {
        evidence: 'Observation visible', confidence: 'medium', questionForTeacher: '',
        subcriteria: Object.fromEntries(criterion.subcriteria!.map(sub => [sub.id, { points: 0, evidence: 'Élément observé' }])),
      }]));
      return route.fulfill({ headers, contentType: 'application/x-ndjson', body:
        JSON.stringify({ message: { content: JSON.stringify({ criteria }) } }) + '\n' +
        JSON.stringify({ done: true, done_reason: 'stop', eval_count: 300 }) + '\n' });
    }
    return route.fulfill({ headers, json: { done: true, message: { content: '{}' } } });
  });
  await page.goto('/');
  await page.evaluate(async (entry) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('companion-correcteur-devoir');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const transaction = database.transaction('diagram-lab-archive', 'readwrite');
    transaction.objectStore('diagram-lab-archive').put(entry);
    await new Promise<void>((resolve, reject) => { transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error); });
    database.close();
  }, archiveEntry);
  await page.reload();
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  const navigation = page.getByRole('navigation', { name: 'Espaces de l’évaluation' });
  await navigation.getByRole('button', { name: 'Tests', exact: true }).click();
  await page.getByRole('group', { name: 'Parcours de test' }).getByRole('button', { name: /Schémas scientifiques/ }).click();
  await navigation.getByRole('button', { name: 'Campagnes' }).click();
  await page.getByRole('button', { name: 'Archives scientifiques' }).click();
  const journal = page.getByRole('region', { name: 'Campagnes de test scientifiques' });
  await journal.getByRole('group', { name: 'Campagnes enregistrées' }).getByRole('button', { name: /Qualité graphique · A\/B\/C/ }).click();
  await journal.getByRole('button', { name: 'Reprendre les passages manquants' }).click();
  await expect(page.getByRole('status', { name: 'Suivi du lancement depuis le radar' })).toContainText(/Qualité graphique A\/B\/C/);
  await expect.poll(() => generationRequests, { timeout: 30_000 }).toBe(1);
  await expect.poll(async () => {
    const reportJson = await page.evaluate(async id => {
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('companion-correcteur-devoir');
        request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
      });
      const transaction = database.transaction('diagram-lab-archive', 'readonly');
      const entry = await new Promise<any>((resolve, reject) => {
        const request = transaction.objectStore('diagram-lab-archive').get(id);
        request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
      });
      database.close();
      return JSON.stringify(entry?.report);
    }, archiveEntry.id);
    const saved = JSON.parse(reportJson ?? 'null');
    const rows = saved?.cases?.find((item: any) => item.caseId === 'A')?.experiments ?? [];
    return rows.length === 3 && rows.every((row: any) => row.status === 'success');
  }, { timeout: 30_000 }).toBe(true);
  expect(generationRequests).toBe(1);
  expect(archiveEntry.profiles).toContain(profile.name);
});
