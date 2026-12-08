import { readFile } from 'node:fs/promises';
import { chooseEvaluationModel, openCustomTests } from './helpers/evaluation-models.ts';
import { expect, test } from '@playwright/test';
import { SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC } from '../../src/evaluation/domain/scientificDiagramFixtures.ts';
import { defaultAiModelConfiguration } from '../../src/shared/domain/aiModelProfiles.ts';

test('un même Gemma peut ouvrir trois radars indépendants selon le niveau de pensée', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(configuration => {
    localStorage.setItem('companion-correcteur:ollama-profiles:v1', JSON.stringify(
      (['off', 'low', 'high'] as const).map(level => ({
        id: 'gemma-' + level,
        name: 'Gemma 26B ' + level,
        mode: 'single',
        updatedAt: '2026-11-22T08:00:00Z',
        configuration: {
          ...configuration,
          endpoint: 'http://localhost:1234/v1',
          apiCompatible: true,
          visionModel: 'google/gemma-4-26b-a4b-qat',
          analysisModel: 'google/gemma-4-26b-a4b-qat',
          correctionMethod: 'generative',
          analysisThinking: level !== 'off',
          analysisReasoningEffort: level === 'off' ? 'medium' : level,
        },
      })),
    ));
  }, defaultAiModelConfiguration);
  await page.reload();
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  const home = page.getByRole('region', { name: 'Tableau de bord des radars' });
  const selector = home.getByLabel('Choisir un LLM');
  await expect(selector.locator('option')).toHaveCount(3);
  await expect(selector.locator('option[value="gemma-off"]')).toContainText('Think Off');
  await expect(selector.locator('option[value="gemma-low"]')).toContainText('Think low');
  await expect(selector.locator('option[value="gemma-high"]')).toContainText('Think high');
  await selector.selectOption('gemma-low');
  await expect(home.getByRole('article', { name: 'Schémas scientifiques' })).toContainText('À évaluer');
  await home.getByRole('button', { name: 'Comparer les LLM' }).click();
  await expect(home.getByRole('group', { name: 'Modèles à superposer' })).toContainText('Gemma 26B');
  await selector.selectOption('gemma-high');
  await expect(selector).toHaveValue('gemma-high');
  await home.getByRole('article', { name: 'Schémas scientifiques' })
    .getByRole('button', { name: 'Détail du radar' }).click();
  await expect(page.getByRole('region', { name: 'Radar des candidats scientifiques' })
    .getByLabel('Choisir un LLM')).toHaveValue('gemma-high');
  await page.reload();
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  await page.getByRole('navigation', { name: 'Espaces de l’évaluation' })
    .getByRole('button', { name: 'Radars' }).click();
  await page.getByRole('article', { name: 'Schémas scientifiques' })
    .getByRole('button', { name: 'Détail du radar' }).click();
  const restored = page.getByRole('region', { name: 'Radar des candidats scientifiques' });
  await expect(restored.getByLabel('Choisir un LLM')).toHaveValue('gemma-high');
});

test('un profil Instruct sans Reasoning garde son réglage dans les radars', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(configuration => {
    localStorage.setItem('companion-correcteur:ollama-profiles:v1', JSON.stringify([{
      id: 'instruct-no-reasoning', name: 'Qwen VL Instruct',
      mode: 'single', updatedAt: '2026-11-22T12:00:00Z',
      configuration: {
        ...configuration, endpoint: 'http://localhost:1234/v1', apiCompatible: true,
        visionModel: 'qwen3-vl-32b-instruct-mlx',
        analysisModel: 'qwen3-vl-32b-instruct-mlx',
        omitReasoningParameter: true, correctionMethod: 'generative',
      },
    }]));
  }, defaultAiModelConfiguration);
  await page.reload();
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  const selector = page.getByRole('region', { name: 'Tableau de bord des radars' }).getByLabel('Choisir un LLM');
  await expect(selector.locator('option[value="instruct-no-reasoning"]')).toContainText('Reasoning non envoyé');
  await page.reload();
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  await expect(page.getByRole('region', { name: 'Tableau de bord des radars' })
    .getByLabel('Choisir un LLM').locator('option[value="instruct-no-reasoning"]'))
    .toContainText('Reasoning non envoyé');
});

test('un même Gemma Think Off avec T0 et T1 reste sélectionnable par configuration', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(configuration => {
    localStorage.setItem('companion-correcteur:ollama-profiles:v1', JSON.stringify(
      ([0, 1] as const).map(temperature => ({
        id: 'gemma-t' + temperature,
        name: 'Gemma 26B',
        mode: 'single',
        updatedAt: '2026-11-22T12:00:00Z',
        configuration: { ...configuration, analysisModel: 'gemma:26b',
          visionModel: 'gemma:26b', analysisTemperature: temperature },
      })),
    ));
  }, defaultAiModelConfiguration);
  await page.reload();
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  const selector = page.getByRole('region', { name: 'Tableau de bord des radars' }).getByLabel('Choisir un LLM');
  await expect(selector.locator('option')).toHaveCount(2);
  await expect(selector.locator('option[value="gemma-t0"]')).toContainText('T0');
  await expect(selector.locator('option[value="gemma-t1"]')).toContainText('T1');
  await selector.selectOption('gemma-t1');
  await expect(selector).toHaveValue('gemma-t1');
});


test('le contexte LM Studio Chat est facultatif et sauvegardé dans les réglages du Laboratoire', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(configuration => {
    localStorage.setItem('companion-correcteur:ollama-configuration:v1', JSON.stringify({
      ...configuration, apiCompatible: true, endpoint: 'http://localhost:1234/api/v1/chat',
      visionModel: 'qwen3-vl-32b-instruct-mlx', analysisModel: 'qwen3-vl-32b-instruct-mlx',
      contextLength: 16384,
    }));
  }, defaultAiModelConfiguration);
  await page.reload();
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  await openCustomTests(page);
  await page.getByRole('button', { name: 'Gérer les configurations' }).click();
  await page.getByRole('dialog', { name: 'Gérer les configurations IA' })
    .getByRole('button', { name: 'Modifier les réglages courants' }).click();
  const editor = page.getByRole('dialog', { name: 'Créer ou modifier une configuration IA' });
  await editor.getByText('Paramètres experts', { exact: true }).click();
  const input = editor.locator('#evaluation-context-length');
  await expect(input).toHaveValue('16384');
  await input.fill('');
  await expect.poll(async () => page.evaluate(() =>
    JSON.parse(localStorage.getItem('companion-correcteur:ollama-configuration:v1') ?? '{}').contextLength))
    .toBeUndefined();
  await input.fill('16384');
  await expect.poll(async () => page.evaluate(() =>
    JSON.parse(localStorage.getItem('companion-correcteur:ollama-configuration:v1') ?? '{}').contextLength))
    .toBe(16384);
});

for (const { effort, split } of [
  { effort: 'medium', split: false }, { effort: 'high', split: false }, { effort: 'high', split: true },
] as const) {
  test('A/B/C manual Responses campaign preserves ' + effort + ' reasoning' + (split ? ' in shared branches' : ''), async ({ page }) => {
    test.setTimeout(60_000);
    await page.addInitScript(({ configuration, effort, split }) => {
      localStorage.setItem('companion-correcteur:ollama-profiles:v1', JSON.stringify([{
        id: 'qwen-reasoning', name: 'Qwen reasoning', mode: 'single', updatedAt: new Date().toISOString(),
        configuration: { ...configuration, endpoint: 'http://localhost:1234/v1/responses', apiCompatible: true,
          analysisModel: 'qwen/qwen3.8-27b', visionModel: 'qwen/qwen3.8-27b', correctionMethod: 'generative',
          analysisThinking: true, analysisReasoningEffort: effort, omitReasoningParameter: false,
          smartZoom: false, criterionByCriterion: split, sharedResponsesCorrection: split,
          ...(split ? { criterionConcurrency: 8, diagramGranularity: 'subcriterion' } : {}) },
      }]));
    }, { configuration: defaultAiModelConfiguration, effort, split });
    const model = 'qwen/qwen3.8-27b';
    const sent: Array<{ path: string; model: string; effort: string | undefined }> = [];
    const parents: string[] = [];
    const childParents: string[] = [];
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*',
      'access-control-allow-methods': 'GET,POST,OPTIONS' };
    const criteria = Object.fromEntries(SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC.criteria.map(criterion => [
      criterion.id, { evidence: 'Observation visible', confidence: 'high', questionForTeacher: '',
        subcriteria: Object.fromEntries(criterion.subcriteria!.map(sub =>
          [sub.id, { points: 0, evidence: 'Élément absent' }])) },
    ]));
    await page.route('http://localhost:1234/**', async route => {
      const request = route.request();
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (request.method() === 'GET') return route.fulfill({ headers, json: { data: [{ id: model }] } });
      const body = request.postDataJSON();
      if (split && body.store && !body.previous_response_id) {
        expect(body.reasoning?.effort).toBe('none');
        const id = 'resp_parent_' + (parents.length + 1);
        parents.push(id);
        return route.fulfill({ headers, json: { id, status: 'completed', output_text: 'OK' } });
      }
      let grading: Record<string, unknown> = criteria;
      if (split) {
        childParents.push(body.previous_response_id);
        const prompt: string = body.input[0].content.at(-1).text;
        const marker = 'Réponds avec un JSON conforme à ce schéma :\n';
        expect(prompt).toContain(marker);
        const schema = JSON.parse(prompt.slice(prompt.lastIndexOf(marker) + marker.length));
        grading = Object.fromEntries(Object.entries(schema.properties.criteria.properties).map(([id, raw]) => {
          const { properties } = raw as { properties: {
            subcriteria?: { properties: Record<string, { properties: { observations?: unknown } }> },
          } };
          return [id, { evidence: 'Non observé', confidence: 'high', questionForTeacher: '', ...(properties.subcriteria ? {
            subcriteria: Object.fromEntries(Object.entries(properties.subcriteria.properties).map(([leaf, value]) => [
              leaf, { points: 0, evidence: 'Non observé', ...(value.properties.observations ? {
                observations: { underlined: false, framed: false, uppercase: false },
              } : {}) },
            ])),
          } : { points: 0 }) }];
        }));
      }
      sent.push({ path: new URL(request.url()).pathname, model: body.model, effort: body.reasoning?.effort });
      return route.fulfill({ headers, json: { id: 'resp_synthetic_' + sent.length, status: 'completed',
        output_text: JSON.stringify({ criteria: grading }), usage: { output_tokens: 300 } } });
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Laboratoire' }).click();
    await page.getByRole('navigation', { name: 'Espaces de l’évaluation' }).getByRole('button', { name: 'Tests', exact: true }).click();
    await page.getByRole('group', { name: 'Parcours de test' }).getByRole('button', { name: /Schémas scientifiques/ }).click();
    await chooseEvaluationModel(page, 'Qwen reasoning');
    const panel = page.getByRole('region', { name: 'Protocole schémas scientifiques' });
    await panel.getByRole('combobox', { name: 'Méthode de correction scientifique à tester' }).selectOption('direct-image-generative');
    const fixtures = panel.getByRole('region', { name: 'Schémas de référence intégrés' });
    await fixtures.getByRole('button', { name: 'Tester les 3 schémas en un clic' }).click();
    const results = fixtures.getByRole('region', { name: 'Résultats des schémas scientifiques' });
    await expect(results.locator('tbody tr')).toHaveCount(3, { timeout: 45_000 });
    await expect(page.getByRole('status', { name: 'Dernière expérience lancée' })).toContainText('TEST TERMINÉ');
    const download = page.waitForEvent('download');
    await results.getByRole('button', { name: 'Exporter le rapport JSON' }).click();
    const report = JSON.parse(await readFile(await (await download).path(), 'utf8'));
    const populated = report.cases.filter((entry: { experiments: unknown[] }) => entry.experiments.length);
    expect(populated.map((entry: { caseId: string }) => entry.caseId).sort()).toEqual(['A', 'B', 'C']);
    for (const item of populated) {
      expect(item.experiments).toHaveLength(1);
      expect(item.experiments[0]).toMatchObject({ status: 'success', method: 'direct-image-generative-thinking',
        thinkingRequested: true, thinkingSetting: effort, benchmarkSettings: { thinking: effort } });
    }
    expect(sent).toEqual(Array.from({ length: split ? 57 : 3 }, () => ({ path: '/v1/responses', model, effort })));
    if (split) {
      expect(parents).toHaveLength(3);
      for (const id of parents) expect(childParents.filter(parent => parent === id)).toHaveLength(19);
      for (const entry of populated) expect(entry.experiments[0].execution).toMatchObject({
        concurrency: 8, granularity: 'subcriterion',
      });
    }
  });
}
