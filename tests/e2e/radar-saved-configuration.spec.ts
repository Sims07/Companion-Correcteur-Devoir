import { expect, test, type Page } from '@playwright/test';
import { defaultAiModelConfiguration } from '../../src/shared/domain/aiModelProfiles.ts';

async function openSavedRadar(page: Page, endpoint = 'http://localhost:1234/v1/responses', smartZoom = false) {
  await page.addInitScript(c => {
    localStorage.setItem('companion-correcteur:ollama-profiles:v1', JSON.stringify([{
      id: 'test-exact', name: 'Qwen exact ×8', mode: 'single', updatedAt: '2026-12-04T06:00:00Z', configuration: c,
    }]));
  }, { ...defaultAiModelConfiguration, endpoint, apiCompatible: true, analysisModel: 'qwen-exact',
    criterionConcurrency: 8, hybridVisualChoice: true, sharedResponsesLab: true, smartZoom,
    analysisTemperature: .32, gradingOutputTokens: 1400 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  const radar = page.getByRole('region', { name: 'Tableau de bord des radars' });
  await radar.getByRole('article', { name: 'Schémas scientifiques' }).getByRole('button', { name: 'Analyse des méthodes' }).click();
  return page.getByRole('button', { name: 'Évaluer la configuration enregistrée' });
}

test.describe.configure({ mode: 'serial', timeout: 180_000 });

for (const zoomMode of ['off', 'crop', 'reject'] as const) {
const smartZoom = zoomMode !== 'off';
test('le vrai bouton exécute les huit cas en hybride ×8 avec contexte mère, zoom ' + zoomMode, async ({ page }) => {
  test.setTimeout(180_000);
  let parents = 0;
  let active = 0;
  let peak = 0;
  let cropRequest = '';
  let crops = 0;
  let rejected = 0;
  let providerFailure = false;
  const decisionParents = new Set<string>();
  const generationParents = new Set<string>();
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
  let release: () => void = () => {};
  const waitOnFirstParent = new Promise<void>(resolve => { release = resolve; });
  await page.route('http://localhost:1234/**', async route => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (request.method() === 'GET') return route.fulfill({ headers, json: { data: [{ id: 'qwen-exact' }] } });
    expect(new URL(request.url()).pathname).toBe('/v1/responses');
    const body = request.postDataJSON();
    expect(body.model).toBe('qwen-exact');
    if (zoomMode === 'reject' && ['resp_exact_inspection', 'resp_reject_1'].includes(body.previous_response_id)) {
      expect(body.tools[0].name).toBe('inspect_region');
      rejected++;
      return route.fulfill({ headers, json: { id: 'resp_reject_' + rejected, status: 'completed', output: [{
        type: 'function_call', name: 'inspect_region', call_id: 'reject_' + rejected,
        arguments: JSON.stringify({ page: 99, x: .1, y: .1, width: .2, height: .2 }),
      }] } });
    }
    if (zoomMode === 'reject' && body.previous_response_id === 'resp_reject_2') {
      expect(body.tools).toBeUndefined();
      expect(body.input[0]).toMatchObject({ type: 'function_call_output', call_id: 'reject_2' });
      return route.fulfill({ headers: { ...headers, 'content-type': 'text/event-stream' },
        body: [
          { type: 'response.reasoning_text.delta', delta: 'Vue globale.' },
          { type: 'response.output_text.delta', delta: cropRequest },
          { type: 'response.completed', response: { id: 'resp_zoom_conclusion', status: 'completed', output: [],
            usage: { output_tokens: 231, output_tokens_details: { reasoning_tokens: 80 } } } },
        ].map(event => 'data: ' + JSON.stringify(event) + '\n\n').join(''),
      });
    }
    if (body.previous_response_id === 'resp_exact_inspection') {
      expect(body.tools[0].name).toBe('inspect_region');
      return route.fulfill({ headers, json: { id: 'resp_exact_tool', status: 'completed', output: [{
        type: 'function_call', name: 'inspect_region', call_id: 'crop',
        arguments: JSON.stringify({ page: 1, x: .1, y: .1, width: .2, height: .2 }),
      }] } });
    }
    if (body.previous_response_id === 'resp_exact_tool') {
      expect(body.input[0]).toMatchObject({ type: 'function_call_output', call_id: 'crop' });
      crops++;
      return route.fulfill({ headers, json: { id: 'resp_exact_crop', status: 'completed', output_text: cropRequest } });
    }
    expect(body.tools).toBeUndefined();
    const answer = (output_text: string, id?: string) => route.fulfill({ headers, json: { output_text, id, status: 'completed',
      usage: { input_tokens: 100, output_tokens: 2, input_tokens_details: { cached_tokens: body.previous_response_id ? 7 : 0 } } } });
    if (body.store && !body.previous_response_id) {
      const parent = 'resp_exact_' + ++parents;
      if (parents === 1) await waitOnFirstParent;
      return answer('OK', parent);
    }
    const prompt = body.input[0].content.at(-1).text;
    if (body.max_output_tokens === 1 && prompt.includes('Réponds par une seule lettre')) {
      decisionParents.add(body.previous_response_id);
      peak = Math.max(peak, ++active);
      // Give one batch an opportunity to dispatch before returning.
      await new Promise(resolve => setTimeout(resolve, 55));
      active--;
      return answer('D', 'resp_decision');
    }
    const schemaText = prompt.split('Réponds avec un JSON conforme à ce schéma :\n').at(-1);
    if (!schemaText || schemaText === prompt) return answer('OK');
    generationParents.add(body.previous_response_id);
    expect(body.temperature).toBe(.32);
    expect(body.max_output_tokens).toBe(1400);
    const schema = JSON.parse(schemaText);
    expect(Boolean(schema.properties.inspection)).toBe(smartZoom);
    const criteria = Object.fromEntries(Object.entries(schema.properties.criteria.properties).map(([id, raw]) => {
      const { properties } = raw as { properties: { subcriteria: { properties: Record<string, { properties: { observations?: unknown } }> } } };
      return [id, { evidence: 'Non observé', confidence: 'high', questionForTeacher: '',
        subcriteria: Object.fromEntries(Object.entries(properties.subcriteria.properties).map(([leaf, value]) => [leaf, {
          points: 0, evidence: 'Non observé',
          ...(Boolean(value.properties.observations) && { observations: { underlined: false, framed: false, uppercase: false } }),
        }])) }];
    }));
    if (zoomMode === 'reject' && body.previous_response_id === 'resp_exact_2' && !providerFailure) {
      providerFailure = true;
      return route.fulfill({ headers, status: 400, json: { error: { message: 'Requête refusée.' } } });
    }
    const title = Object.values(criteria).find(item => 'title-horizontal' in item.subcriteria);
    if (smartZoom && !cropRequest && (zoomMode !== 'reject' || title)) {
      if (zoomMode === 'reject') {
        const evidence = 'Le titre est horizontal sur la vue globale.';
        title!.evidence = evidence;
        Object.assign(title!.subcriteria['title-horizontal']!, { points: .33, evidence });
      }
      cropRequest = JSON.stringify({ criteria });
      return answer(JSON.stringify({ criteria, inspection: {
        kind: 'visual', detail: 'Pointe', reason: 'Petit détail', zone: 'En haut à gauche', verify: 'Cible',
      } }), 'resp_exact_inspection');
    }
    return answer(JSON.stringify({ criteria }), 'resp_generation');
  });
  const button = await openSavedRadar(page, undefined, smartZoom);
  await button.click();
  const report = page.getByRole('region', { name: 'Batterie de la configuration enregistrée' });
  await expect(report.getByRole('button', { name: 'Arrêter la batterie' })).toBeVisible();
  await expect(button).toBeDisabled();
  // Preparing the first image can take longer than the default 5 s on WebKit CI.
  await expect.poll(() => parents, { timeout: 20_000 }).toBe(1);
  await page.getByRole('navigation', { name: 'Espaces de l’évaluation' }).getByRole('button', { name: 'Tests', exact: true }).click();
  await expect(report.getByRole('button', { name: 'Arrêter la batterie' })).toBeVisible();
  release();
  await expect(report.getByRole('button', { name: 'Exporter la batterie JSON' })).toBeVisible({ timeout: 150_000 });
  await expect(report.getByRole('row')).toHaveCount(9);
  await expect(report.getByText(new RegExp('Zoom ' + (smartZoom ? 'activé' : 'désactivé') + '.*Contexte mère activé.*×8'))).toBeVisible();
  expect(parents).toBe(8);
  expect(decisionParents).toEqual(generationParents);
  expect(decisionParents.size).toBe(8);
  expect(peak).toBe(8);
  expect(crops).toBe(zoomMode === 'crop' ? 1 : 0);
  expect(rejected).toBe(zoomMode === 'reject' ? 2 : 0);
  if (zoomMode === 'reject') {
    await expect(report.getByText('Comparaison non concluante', { exact: false })).toBeVisible();
    await expect(report.getByRole('row').nth(1).getByRole('cell').first()).toHaveText('0,33');
    await expect(report.getByRole('row').nth(2)).toContainText('Requête refusée ou interrompue par le fournisseur');
    const history = await page.evaluate(() => JSON.parse(localStorage.getItem('companion-correcteur:grading-diagnostics:v1') ?? '[]'));
    expect(history).toContainEqual(expect.objectContaining({
      result: 'validated', attempts: 1, calls: expect.arrayContaining([expect.objectContaining({
        validation: 'valid', syntax: 'valid', providerStatus: 'completed', rejectedZooms: 2,
      })]),
    }));
  }
});
}

test('refuse la surcharge Chat vers Responses avant le moindre appel', async ({ page }) => {
  const button = await openSavedRadar(page, 'http://localhost:1234/api/v1/chat');
  await expect(button).toBeDisabled();
  await expect(page.getByText(/Aucun changement de transport automatique/)).toBeVisible();
});

test('l’arrêt annule la campagne sans créer un faux résultat', async ({ page }) => {
  const button = await openSavedRadar(page);
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
  let release: () => void = () => {};
  const waitOnParent = new Promise<void>(resolve => { release = resolve; });
  let posted = false;
  await page.route('http://localhost:1234/**', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (route.request().method() === 'GET') return route.fulfill({ headers, json: { data: [{ id: 'qwen-exact' }] } });
    posted = true;
    await waitOnParent;
    await route.fulfill({ headers, json: { id: 'late', status: 'completed', output_text: 'OK' } }).catch(() => {});
  });
  await button.click();
  await expect.poll(() => posted).toBe(true);
  const report = page.getByRole('region', { name: 'Batterie de la configuration enregistrée' });
  await report.getByRole('button', { name: 'Arrêter la batterie' }).click();
  release();
  await expect(report.getByText(/Batterie interrompue/)).toBeVisible();
  await expect(report.getByRole('button', { name: 'Exporter la batterie JSON' })).toHaveCount(0);
  await expect(button).toBeEnabled();
});
