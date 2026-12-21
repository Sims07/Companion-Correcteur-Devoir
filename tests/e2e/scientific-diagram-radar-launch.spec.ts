import { completionFixture } from './helpers/chatCompletions.ts';
import { expect, test } from '@playwright/test';
import { buildBlindVisualObservationReport } from '../../src/evaluation/domain/scientificDiagramBlindGraph.ts';
import { DIAGRAM_SENSITIVITY_CASES } from '../../src/evaluation/domain/scientificDiagramSensitivity.ts';
import { summarizeDiagramLabReport } from '../../src/evaluation/domain/diagramLabHistory.ts';
import { defaultAiModelConfiguration } from '../../src/shared/domain/aiModelProfiles.ts';
import { buildDiagramLabRadar } from '../../src/evaluation/domain/diagramLabRadar.ts';
import { SCIENTIFIC_DIAGRAM_LABEL_POINTER_TARGET } from '../../src/evaluation/domain/scientificDiagramFixtures.ts';

const report = buildBlindVisualObservationReport(DIAGRAM_SENSITIVITY_CASES.map((item) => ({
  caseId: item.id, profileId: 'radar-prof', profileName: 'Vision à compléter',
  model: 'vision:4b', repetition: 1, status: 'success' as const, durationMs: 37_000_000, providerDurationMs: 2000,
  observations: { ...item.gold }, arrowCount: 2, containmentCount: 1,
})), 1, '2026-11-10T12:00:00Z');

test('D1 radar evaluation unloads the native model without calling unsupported Chat', async ({ page }) => {
  const requests: Array<{ path: string; model: string; keepAlive?: unknown }> = [];
  const loaded = new Set(['d1:3b', 'qwen3.5:4b']);
  await page.route('http://localhost:1234/**', async rawRoute => {
  const route = completionFixture(rawRoute);
  if (new URL(route.request().url()).pathname === '/v1/models') return route.fulfill({ json: { data: [] } });
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const body = request.method() === 'POST' ? JSON.parse(request.postData() || '{}') as {
      model?: string; keep_alive?: unknown; questions?: Record<string, { type?: string; criteria?: Record<string, string> }>;
    } : {};
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*',
      'access-control-allow-methods': 'GET,POST,OPTIONS', 'content-type': 'application/json' };
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers }); return;
    }
    requests.push({ path, model: body.model ?? '', keepAlive: body.keep_alive });
    if (path === '/api/tags') {
      await route.fulfill({ status: 200, headers, body: JSON.stringify({ models: [
        { name: 'd1:3b' }, { name: 'qwen3.5:4b' },
      ] }) }); return;
    }
    if (path === '/api/show') {
      await route.fulfill({ status: 200, headers, body: JSON.stringify({ capabilities: ['completion', 'vision'] }) }); return;
    }
    if (path === '/api/ps') {
      await route.fulfill({ status: 200, headers, body: JSON.stringify({
        models: [...loaded].map((name) => ({ name })),
      }) }); return;
    }
    if (path === '/v1/systemone') {
      // Normal decisions reload D1; only the explicit cleanup removes it.
      if (body.keep_alive === 0) loaded.delete('d1:3b');
      else loaded.add('d1:3b');
      const answers = Object.fromEntries(Object.entries(body.questions ?? {}).map(([id, question]) => {
        const choice = Object.keys(question.criteria ?? {})[0] ?? 'present';
        return [id, question.type === 'noul' ? { noul: 0.9 }
          : { type: 'choice', choice, probabilities: { [choice]: 1 }, confidence: 1 }];
      }));
      await route.fulfill({ status: 200, headers, body: JSON.stringify({ answers }) }); return;
    }
    if (path === '/api/generate') {
      if (body.keep_alive === 0) loaded.delete(body.model ?? '');
      await route.fulfill({ status: 200, headers, body: JSON.stringify({ done: true }) }); return;
    }
    if (path === '/v1/chat/completions' && body.model === 'qwen3.5:4b') {
      loaded.add('qwen3.5:4b');
      await route.fulfill({ status: 200, headers, body: JSON.stringify({
        model: 'qwen3.5:4b', message: { content: 'Cellule végétale, noyau, ADN, mitose.' },
        done: true, done_reason: 'stop',
      }) + '\n' }); return;
    }
    await route.fulfill({ status: 400, headers, body: JSON.stringify({ error: 'unsupported call' }) });
  });
  await page.goto('/');
  await page.evaluate((configuration) => {
    localStorage.setItem('companion-correcteur:ollama-profiles:v1', JSON.stringify([{
      id: 'd1-with-vision', name: 'D1 avec Vision', mode: 'single',
      updatedAt: '2026-11-12T13:00:00Z',
      configuration: { ...configuration, endpoint: 'http://localhost:1234/api/v1/chat',
        visionModel: 'qwen3.5:4b', analysisModel: 'd1:3b', decisionModel: 'd1:3b',
        correctionMethod: 'decision' },
    }]));
  }, defaultAiModelConfiguration);
  await page.reload();
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  const science = page.getByRole('region', { name: 'Tableau de bord des radars' })
    .getByRole('article', { name: 'Schémas scientifiques' });
  await science.getByRole('button', { name: 'Évaluer en schémas scientifiques' }).click();
  // Two decision calls prove the sequence continued into the
  // next scientific fixture instead of being cancelled after the first D1 run.
  await expect.poll(() => requests.filter((req) => req.path === '/v1/systemone'
    && req.model === 'd1:3b').length, { timeout: 30_000 })
    .toBeGreaterThanOrEqual(2);
  expect(requests.filter((req) => req.path === '/v1/chat/completions' && req.model === 'd1:3b')).toEqual([]);
});

test('D1 with a legacy self-Vision setting uses native image decisions, never unsupported Chat', async ({ page }) => {
  const calls: string[] = [];
  await page.route('http://localhost:1234/**', async rawRoute => {
  const route = completionFixture(rawRoute);
  if (new URL(route.request().url()).pathname === '/v1/models') return route.fulfill({ json: { data: [] } });
    const request = route.request();
    const path = new URL(request.url()).pathname;
    calls.push(path);
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*',
      'access-control-allow-methods': 'GET,POST,OPTIONS', 'content-type': 'application/json' };
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers }); return;
    }
    if (path === '/api/tags') {
      await route.fulfill({ status: 200, headers, body: JSON.stringify({ models: [{ name: 'd1:3b' }] }) }); return;
    }
    if (path === '/api/ps') {
      await route.fulfill({ status: 200, headers, body: JSON.stringify({ models: [] }) }); return;
    }
    if (path === '/api/show') {
      await route.fulfill({ status: 200, headers, body: JSON.stringify({ capabilities: ['completion', 'vision'] }) }); return;
    }
    if (path === '/v1/systemone') {
      const body = request.postDataJSON() as { questions?: Record<string, { criteria?: Record<string, string> }> };
      const answers = Object.fromEntries(Object.entries(body.questions ?? {}).map(([id, question]) => {
        const choice = Object.keys(question.criteria ?? {})[0] ?? 'present';
        return [id, { type: 'choice', choice, probabilities: { [choice]: 1 }, confidence: 1 }];
      }));
      await route.fulfill({ status: 200, headers, body: JSON.stringify({ answers }) }); return;
    }
    if (path === '/api/generate') {
      await route.fulfill({ status: 200, headers, body: JSON.stringify({ done: true }) }); return;
    }
    await route.fulfill({ status: 400, headers, body: JSON.stringify({ error: 'unsupported call' }) });
  });
  await page.goto('/');
  await page.evaluate((configuration) => {
    localStorage.setItem('companion-correcteur:ollama-profiles:v1', JSON.stringify([{
      id: 'd1-wrong-reader', name: 'D1', mode: 'single', updatedAt: '2026-11-12T13:00:00Z',
      configuration: { ...configuration, endpoint: 'http://localhost:1234/api/v1/chat',
        analysisModel: 'd1:3b', decisionModel: 'd1:3b', visionModel: 'd1:3b',
        correctionMethod: 'decision' },
    }]));
  }, defaultAiModelConfiguration);
  await page.reload();
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  const scientific = page.getByRole('region', { name: 'Tableau de bord des radars' })
    .getByRole('article', { name: 'Schémas scientifiques' });
  await scientific.getByRole('button', { name: 'Évaluer en schémas scientifiques' }).click();
  await expect.poll(() => calls.includes('/v1/systemone'), { timeout: 30_000 }).toBe(true);
  expect(calls).not.toContain('/v1/chat/completions');
});

test('the dashboard launches scientific batteries on a configured compatible LAN host', async ({ page }) => {
  const serverRequests: string[] = [];
  await page.route('https://192.168.1.42:1234/**', async rawRoute => {
  const route = completionFixture(rawRoute);
  if (new URL(route.request().url()).pathname === '/v1/models') return route.fulfill({ json: { data: [] } });
    const path = new URL(route.request().url()).pathname;
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*',
      'access-control-allow-methods': 'GET,POST,OPTIONS', 'content-type': 'application/json' };
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers });
      return;
    }
    serverRequests.push(path);
    await route.fulfill({ status: 200, headers, body: JSON.stringify(path === '/api/tags'
      ? { models: [{ name: 'gemma4:e4b', model: 'gemma4:e4b' }] }
      : path === '/api/show'
        ? { model_info: {}, capabilities: ['completion', 'vision'] }
        : { message: { content: '{"summary":"essai","criteria":[]}' }, done: true, done_reason: 'stop' }) });
  });
  await page.goto('/');
  await page.evaluate((configuration) => {
    localStorage.setItem('companion-correcteur:ollama-profiles:v1', JSON.stringify([{
      id: 'gemma-no-vision', name: 'Gemma directe', mode: 'single',
      updatedAt: '2026-11-12T10:00:00Z',
      configuration: { ...configuration, endpoint: 'https://192.168.1.42:1234/v1/chat/completions',
        apiCompatible: true, visionModel: '', analysisModel: 'gemma4:e4b',
        generativeModel: 'gemma4:e4b', correctionMethod: 'generative' },
    }]));
  }, defaultAiModelConfiguration);
  await page.reload();
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  const dashboard = page.getByRole('region', { name: 'Tableau de bord des radars' });
  await dashboard.getByLabel('Choisir un LLM').selectOption('gemma-no-vision');
  await dashboard.getByRole('article', { name: 'Schémas scientifiques' })
    .getByRole('button', { name: 'Évaluer en schémas scientifiques' }).click();

  const nav = page.getByRole('navigation', { name: 'Espaces de l’évaluation' });
  await expect(nav.getByRole('button', { name: 'Tests', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('group', { name: 'Modèles sélectionnés pour les tests' })).toContainText('Gemma directe');
  // This status must be present while fixtures are being prepared or tested,
  // not only after a long-running Ollama call has returned.
  await expect(page.getByRole('status', { name: 'Suivi du lancement depuis le radar' })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Dernière expérience lancée' }))
    .toContainText('Schémas scientifiques · qualité graphique A/B/C');
  const radarContext = page.getByRole('group', { name: 'Méthode et moteur du test radar' });
  await expect(radarContext).toContainText('Stratégie choisie : Image → LLM → correction directe · référence');
  await expect(radarContext).toContainText('Batterie');
  await expect(radarContext).toContainText('Moteur utilisé :');
  // The former graph-only localhost check aborted before any Ollama request.
  await expect.poll(() => serverRequests.includes('/v1/chat/completions'), { timeout: 30_000 }).toBe(true);
  await expect(page.getByRole('status', { name: 'Suivi du lancement depuis le radar' }))
    .not.toContainText('Lancement impossible');
});

test('a missing radar axis leads directly to its automatic fixture battery on the same saved profile', async ({ page }) => {
  await page.goto('/');
  const entry = summarizeDiagramLabReport(report, 'finished');
  const profile = {
    id: 'radar-prof', name: 'Vision à compléter', mode: 'single', updatedAt: '2026-11-10T12:00:00Z',
    configuration: { ...defaultAiModelConfiguration, visionModel: 'vision:4b',
      analysisModel: 'vision:4b', generativeModel: 'vision:4b', correctionMethod: 'generative' },
  };
  const alternateProfile = { ...profile, id: 'radar-other', name: 'Autre configuration',
    configuration: { ...profile.configuration, visionModel: 'another:4b', analysisModel: 'another:4b',
      generativeModel: 'another:4b' } };
  await page.evaluate(async ({ entry, profile, alternateProfile }) => {
    localStorage.setItem('companion-correcteur:ollama-profiles:v1', JSON.stringify([profile, alternateProfile]));
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('companion-correcteur-devoir');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction('diagram-lab-archive', 'readwrite');
    tx.objectStore('diagram-lab-archive').put(entry);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, { entry, profile, alternateProfile });
  await page.reload();
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  await page.getByRole('navigation', { name: 'Espaces de l’évaluation' }).getByRole('button', { name: 'Tests', exact: true }).click();
  const nav = page.getByRole('navigation', { name: 'Espaces de l’évaluation' });
  await nav.getByRole('button', { name: 'Radars' }).click();
  await page.getByRole('article', { name: 'Schémas scientifiques' }).getByRole('button', { name: 'Détail du radar' }).click();
  const radar = page.getByRole('region', { name: 'Radar des candidats scientifiques' });
  await radar.getByLabel('Choisir un LLM').selectOption('radar-other');
  await radar.getByRole('group', { name: 'Axe à examiner' }).getByRole('button', { name: /Qualité graphique/ }).click();
  await expect(radar.getByText('Non mesuré').first()).toBeVisible();
  await expect(radar.getByText(/Qualité graphique A\/B\/C · 1 passage/)).toBeVisible();

  await radar.getByRole('button', { name: 'Lancer le test manquant' }).click();
  await expect(nav.getByRole('button', { name: 'Tests' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('group', { name: 'Parcours de test' })
    .getByRole('button', { name: /Schémas scientifiques/ })).toHaveAttribute('aria-pressed', 'true');
  const running = page.getByRole('status', { name: 'Dernière expérience lancée' });
  await expect(running).toBeVisible();
  await expect(running).toContainText('Autre configuration');
  await expect(running).toContainText('Schémas scientifiques · qualité graphique A/B/C');
  // No previously selected unrelated model is invoked by this shortcut.
  await expect(page.getByRole('group', { name: 'Modèles sélectionnés pour les tests' })).toContainText('Autre configuration');
  await nav.getByRole('button', { name: 'Radars' }).click();
  await page.getByRole('article', { name: 'Schémas scientifiques' }).getByRole('button', { name: 'Détail du radar' }).click();
  await expect(page.getByRole('region', { name: 'Radar des candidats scientifiques' }).getByLabel('Choisir un LLM'))
    .toHaveValue('radar-other');
  await page.reload();
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  await page.getByRole('navigation', { name: 'Espaces de l’évaluation' }).getByRole('button', { name: 'Tests', exact: true }).click();
  await page.getByRole('navigation', { name: 'Espaces de l’évaluation' }).getByRole('button', { name: 'Radars' }).click();
  await page.getByRole('article', { name: 'Schémas scientifiques' }).getByRole('button', { name: 'Détail du radar' }).click();
  await expect(page.getByRole('region', { name: 'Radar des candidats scientifiques' }).getByLabel('Choisir un LLM'))
    .toHaveValue('radar-other');
});

test('evaluating a new model continues both batteries after switching to Teacher mode', async ({ page }) => {
  test.setTimeout(60_000);
  let firstRun = true;
  let releaseFirstRequest!: () => void;
  const firstRequestGate = new Promise<void>(resolve => { releaseFirstRequest = resolve; });
  await page.route('http://localhost:1234/**', async rawRoute => {
  const route = completionFixture(rawRoute);
  if (new URL(route.request().url()).pathname === '/v1/models') return route.fulfill({ json: { data: [] } });
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/tags') return route.fulfill({ json: { models: [{ name: 'fresh:4b' }] } });
    if (path === '/api/show') return route.fulfill({ json: { capabilities: ['completion', 'vision'] } });
    if (path === '/api/ps') return route.fulfill({ json: { models: [] } });
    if (path !== '/v1/chat/completions') return route.fulfill({ status: 404, body: '{}' });
    if (route.request().postDataJSON()?.keep_alive === 0) return route.fulfill({ json: { done: true } });
    if (firstRun) {
      firstRun = false;
      await firstRequestGate;
    }
    return route.fulfill({ status: 400, json: { error: 'Réponse simulée' } });
  });
  await page.goto('/');
  await page.evaluate((configuration) => {
    localStorage.setItem('companion-correcteur:ollama-profiles:v1', JSON.stringify([{
      id: 'new-radar-model', name: 'Nouveau modèle', mode: 'single', updatedAt: '2026-11-11T12:00:00Z',
      configuration: { ...configuration, endpoint: 'http://localhost:1234/v1/chat/completions', visionModel: 'fresh:4b', analysisModel: 'fresh:4b',
        generativeModel: 'fresh:4b', correctionMethod: 'generative' },
    }]));
  }, defaultAiModelConfiguration);
  await page.reload();
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  await page.getByRole('navigation', { name: 'Espaces de l’évaluation' }).getByRole('button', { name: 'Tests', exact: true }).click();
  const nav = page.getByRole('navigation', { name: 'Espaces de l’évaluation' });
  await nav.getByRole('button', { name: 'Radars' }).click();
  await page.getByRole('article', { name: 'Schémas scientifiques' }).getByRole('button', { name: 'Détail du radar' }).click();
  const radar = page.getByRole('region', { name: 'Radar des candidats scientifiques' });
  await radar.getByLabel('Choisir un LLM').selectOption('new-radar-model');
  await expect(radar.getByText(/2 batteries de test à enchaîner automatiquement/)).toBeVisible();
  await radar.getByRole('button', { name: 'Évaluer le modèle' }).click();
  await expect(nav.getByRole('button', { name: 'Tests' })).toHaveAttribute('aria-current', 'page');
  const running = page.getByRole('status', { name: 'Dernière expérience lancée' });
  await expect(running).toBeVisible();
  await expect(running).toContainText('Schémas scientifiques');
  await expect(page.getByRole('group', { name: 'Modèles sélectionnés pour les tests' })).toContainText('Nouveau modèle');
  await expect.poll(() => firstRun).toBe(false);
  await page.getByRole('button', { name: 'Paramètres généraux' }).click();
  const settings = page.getByRole('dialog', { name: 'Paramètres généraux' });
  await settings.getByRole('switch', { name: 'Mode Laboratoire' }).uncheck();
  await settings.getByRole('button', { name: 'Fermer la fenêtre' }).click();
  await expect(page).toHaveURL(/#\/devoirs$/);
  await expect(running).toHaveCount(0);
  releaseFirstRequest();

  await expect.poll(() => page.evaluate(async () => {
    const open = indexedDB.open('companion-correcteur-devoir');
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      const entries = db.transaction('diagram-lab-archive', 'readonly').objectStore('diagram-lab-archive').getAll();
      return await new Promise<string[]>((resolve, reject) => {
        entries.onsuccess = () => resolve(entries.result
          .filter(entry => entry.state === 'finished')
          .map(entry => entry.protocol as string).sort());
        entries.onerror = () => reject(entries.error);
      });
    } finally {
      db.close();
    }
  }), { timeout: 40_000 }).toEqual(['arrows', 'reference']);
  await page.getByRole('button', { name: 'Paramètres généraux' }).click();
  await settings.getByRole('switch', { name: 'Mode Laboratoire' }).check();
  await settings.getByRole('button', { name: 'Fermer la fenêtre' }).click();
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  await nav.getByRole('button', { name: 'Campagnes' }).click();
  await expect(page.getByRole('group', { name: 'Campagnes enregistrées' }).getByRole('button')).toHaveCount(2);
});

test('partial observation radar targets A/B/C x3 to fill graphics and stability in one battery', async ({ page }) => {
  const model = 'vision:4b';
  const profile = {
    id: 'radar-prof', name: 'Vision à compléter', mode: 'single', updatedAt: '2026-11-11T14:40:00Z',
    configuration: { ...defaultAiModelConfiguration, visionModel: model,
      analysisModel: model, generativeModel: model, correctionMethod: 'generative' },
  };
  const makeRuns = (observations: Record<string, string>) => [{
    profileId: profile.id, profileName: profile.name, model, repetition: 1, status: 'success',
    method: 'direct-image-generative', durationMs: 37_000_000, providerDurationMs: 2000,
    observations: Object.entries(observations).map(([key, choice]) => ({ key, choice })),
  }];
  const arrows = {
    format: 'companion-scientific-diagram-fixture-report', createdAt: '2026-11-11T14:39:00Z',
    plannedRepetitions: 1, localOnly: true, cases: (['D', 'E'] as const).map((id) => ({
      caseId: id, label: id, gold: { [SCIENTIFIC_DIAGRAM_LABEL_POINTER_TARGET]: id === 'D' ? 'present' : 'absent' },
      // E was incorrectly accepted, leading to the 50/100 arrow score seen in the screenshot.
      experiments: makeRuns({ [SCIENTIFIC_DIAGRAM_LABEL_POINTER_TARGET]: 'present' }),
      summaries: [],
    })),
  };
  const semantic = {
    format: 'companion-scientific-diagram-sensitivity-report',
    createdAt: '2026-11-11T14:38:00Z', plannedRepetitions: 1, localOnly: true,
    promptModes: ['standard'], statistics: [],
    cases: DIAGRAM_SENSITIVITY_CASES.map((item) => ({
      caseId: item.id, label: item.label, promptMode: 'standard',
      experiments: makeRuns(item.gold),
    })),
  };
  const entries = [
    summarizeDiagramLabReport(report, 'finished'),
    summarizeDiagramLabReport(arrows as unknown as Parameters<typeof summarizeDiagramLabReport>[0], 'finished'),
    summarizeDiagramLabReport(semantic as unknown as Parameters<typeof summarizeDiagramLabReport>[0], 'finished'),
  ];
  const candidate = buildDiagramLabRadar(entries, 'model').find((item) => item.id === model);
  expect(candidate?.measured).toBe(7);
  expect(candidate?.axes.graphics.value).toBeNull();
  expect(candidate?.axes.stability.value).toBeNull();
  expect(candidate?.axes.arrows.value).toBe(50);
  expect(candidate?.axes.precision.value).toBe(50);

  await page.goto('/');
  await page.evaluate(async ({ entries: saved, profile: savedProfile }) => {
    localStorage.setItem('companion-correcteur:ollama-profiles:v1', JSON.stringify([savedProfile]));
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('companion-correcteur-devoir');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction('diagram-lab-archive', 'readwrite');
    for (const entry of saved) tx.objectStore('diagram-lab-archive').put(entry);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, { entries, profile });
  await page.reload();
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  await page.getByRole('navigation', { name: 'Espaces de l’évaluation' }).getByRole('button', { name: 'Tests', exact: true }).click();
  const nav = page.getByRole('navigation', { name: 'Espaces de l’évaluation' });
  await nav.getByRole('button', { name: 'Radars' }).click();
  await page.getByRole('article', { name: 'Schémas scientifiques' }).getByRole('button', { name: 'Détail du radar' }).click();
  const radar = page.getByRole('region', { name: 'Radar des candidats scientifiques' });
  await radar.getByLabel('Choisir un LLM').selectOption(profile.id);
  await expect(radar.getByText(/3 caractéristique\(s\) à mesurer sur sept/)).toBeVisible();
  await expect(radar.getByText(/1 batterie de test à enchaîner automatiquement · Qualité graphique A\/B\/C · 3 passages/)).toBeVisible();
  await radar.getByRole('button', { name: 'Compléter les axes manquants' }).click();
  await expect(nav.getByRole('button', { name: 'Tests' })).toHaveAttribute('aria-current', 'page');
  // The compact workspace intentionally hides the radar return note while
  // a long inference is running. Assert the durable navigation and exact
  // selected model instead of racing that transient status element.
  await expect(page.getByRole('group', { name: 'Modèles sélectionnés pour les tests' })
    .getByText('Vision à compléter')).toBeVisible();
});
