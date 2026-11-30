import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { defaultAiModelConfiguration } from '../../src/shared/domain/aiModelProfiles.ts';

test('compare le continu et les vagues et exporte les mesures', async ({ page }) => {
  const img = Buffer.from('UklGRjoAAABXRUJQVlA4IC4AAACQAwCdASpAAEAAPm02mEkkIyKhIggAgA2JaQAAEDdTUAV4hbkAAP77IYAAAAAA', 'base64');
  await page.route(/scientific-mitosis-10(?:-[^/?.]+)?\.webp(?:\?.*)?$/, route =>
    ['image', 'fetch'].includes(route.request().resourceType()) ? route.fulfill({ contentType: 'image/webp', body: img }) : route.continue());
  await page.addInitScript(configuration => {
    localStorage.setItem('companion-correcteur:ollama-profiles:v1', JSON.stringify([{
      id: 'vision', name: 'Vision locale', mode: 'single', updatedAt: new Date().toISOString(),
      configuration: { ...configuration, apiCompatible: true, endpoint: location.origin + '/v1/responses', analysisModel: 'vision' },
    }]));
  }, defaultAiModelConfiguration);

  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  let activeCalls = 0;
  let gradingCalls = 0;
  let stall = true;
  await page.route('**/v1/responses', async route => {
    const body = route.request().postDataJSON();
    const text = body.input[0].content.at(-1).text;
    const prompt = text.split('Réponds avec un JSON conforme à ce schéma :\n')[1];
    if (!prompt) {
      await route.fulfill({ json: { status: 'completed', output_text: 'OK' } });
      return;
    }
    activeCalls++;
    gradingCalls++;
    if (stall) { stall = false; await hold; }
    try {
      const criteriaSchema = JSON.parse(prompt).properties.criteria.properties;
      const criteria = Object.fromEntries(Object.entries(criteriaSchema).map(([id, value]) => {
        const leaves = (value as { properties: { subcriteria: { properties: Record<string, unknown> } } }).properties.subcriteria.properties;
        return [id, { evidence: 'Visible', confidence: 'high', questionForTeacher: '',
          subcriteria: Object.fromEntries(Object.keys(leaves).map(leaf => [leaf, { points: 0, evidence: 'Non observé' }])) }];
      }));
      await route.fulfill({ json: { status: 'completed', output_text: JSON.stringify({ criteria }),
        usage: { input_tokens: 100, output_tokens: 20 } } });
    } finally { activeCalls--; }
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  await page.getByRole('navigation', { name: 'Espaces de l’évaluation' }).getByRole('button', { name: 'Tests', exact: true }).click();
  await page.getByRole('group', { name: 'Parcours de test' }).getByRole('button', { name: /Schémas scientifiques/ }).click();
  await page.getByRole('link', { name: 'Cache multimodal et contexte partagé' }).click();
  const panel = page.getByRole('region', { name: 'Parallélisme des schémas' });
  await panel.getByLabel('Campagne').selectOption('scheduling');
  await panel.getByLabel('Schéma B', { exact: true }).uncheck();
  await panel.getByLabel('Schéma C', { exact: true }).uncheck();
  for (const n of [1, 4, 8]) await panel.getByLabel('Concurrence ×' + n, { exact: true }).uncheck();
  await panel.getByLabel('Répétitions').selectOption('1');
  const start = panel.getByRole('button', { name: 'Comparer les ordonnancements' });
  await start.click();
  await expect(start).toBeDisabled();
  await expect.poll(() => gradingCalls).toBeGreaterThan(2); // continuous mode refills while the first call is held
  expect(activeCalls).toBeGreaterThanOrEqual(1);
  release();
  await expect(panel.getByRole('status')).toContainText('Comparaison des ordonnancements terminée.');
  const result = panel.getByRole('table');
  await expect(result.getByRole('row').filter({ hasText: 'Vagues synchronisées' })).toContainText('1 / 1');
  const download = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Exporter l’ordonnancement JSON' }).click();
  const report = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  expect(report.complete).toBe(true);
  expect(report.samples.map((row: { sample: { exact: number } }) => row.sample.exact)).toHaveLength(2);
  expect(report.samples[1].sample.scheduling.waves.slice(1).map((wave: { calls: unknown[] }) => wave.calls.length))
    .toEqual([2, 2, 2, 2, 2, 2, 2, 2, 2, 1]);
});
