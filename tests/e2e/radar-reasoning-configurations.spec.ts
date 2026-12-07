import { readFile } from 'node:fs/promises';
import { chooseEvaluationModel, openCustomTests } from './helpers/evaluation-models.ts';
import { expect, test } from '@playwright/test';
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

for (const effort of ['medium', 'high'] as const) {
  test('A/B/C manual Responses campaign preserves ' + effort + ' reasoning', async ({ page }) => {
    test.setTimeout(60_000);
    await page.addInitScript(({ configuration, effort }) => {
      localStorage.setItem('companion-correcteur:ollama-profiles:v1', JSON.stringify([{
        id: 'qwen-reasoning', name: 'Qwen reasoning', mode: 'single', updatedAt: new Date().toISOString(),
        configuration: { ...configuration, endpoint: location.origin + '/v1/responses', apiCompatible: true,
          analysisModel: 'qwen/qwen3.8-27b', visionModel: 'qwen/qwen3.8-27b', correctionMethod: 'generative',
          analysisThinking: true, analysisReasoningEffort: effort, omitReasoningParameter: false,
          smartZoom: false, criterionByCriterion: true, sharedResponsesCorrection: false },
      }]));
    }, { configuration: defaultAiModelConfiguration, effort });
    const requests: string[] = [];
    await page.route('**/v1/responses', async route => {
      const body = route.request().postDataJSON();
      const prompt = body.input[0].content.at(-1).text;
      const marker = 'Réponds avec un JSON conforme à ce schéma :\n';
      if (!prompt.includes(marker)) return route.fulfill({ json: { status: 'completed', output_text: 'OK' } });
      requests.push(body.reasoning?.effort);
      const schema = JSON.parse(prompt.split(marker).at(-1));
      const criteria = Object.fromEntries(Object.entries(schema.properties.criteria.properties).map(([id, value]) => {
        const leaves = (value as { properties: { subcriteria: { properties: Record<string, { properties: Record<string, unknown> }> } } }).properties.subcriteria.properties;
        return [id, { evidence: 'Non observé', confidence: 'high', questionForTeacher: '',
          subcriteria: Object.fromEntries(Object.entries(leaves).map(([sid, leaf]) => [sid, {
            points: 0, evidence: 'Non observé', ...(leaf.properties.observations ? {
              observations: { underlined: false, framed: false, uppercase: false } } : {}),
          }])) }];
      }));
      return route.fulfill({ json: { status: 'completed', output_text: JSON.stringify({ criteria }),
        usage: { input_tokens: 100, output_tokens: 50 } } });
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
    expect(requests.length).toBeGreaterThanOrEqual(3);
    expect(new Set(requests)).toEqual(new Set([effort]));
    const download = page.waitForEvent('download');
    await results.getByRole('button', { name: 'Exporter le rapport JSON' }).click();
    const report = JSON.parse(await readFile(await (await download).path(), 'utf8'));
    for (const item of report.cases.filter((entry: { caseId: string }) => ['A', 'B', 'C'].includes(entry.caseId))) {
      expect(item.experiments).toHaveLength(1);
      expect(item.experiments[0]).toMatchObject({ status: 'success', method: 'direct-image-generative-thinking',
        thinkingRequested: true, thinkingSetting: effort, benchmarkSettings: { thinking: effort } });
    }
  });
}
