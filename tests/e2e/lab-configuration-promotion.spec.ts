import { expect, test } from '@playwright/test';
import { openCustomTests } from './helpers/evaluation-models.ts';

test('a configuration is promoted without a Radar run and editing it cannot change the active revision', async ({page}) => {
  const model = 'modele-local';
  await page.addInitScript(model => {
    if (sessionStorage.getItem('configuration-promotion-seeded')) return;
    sessionStorage.setItem('configuration-promotion-seeded','true');
    localStorage.setItem('companion:correction-ai:v1', JSON.stringify({
      primary: { provider: 'ollama', model, address: 'http://localhost:11434', token: '' }, adopted: [],
    }));
    localStorage.setItem('companion-correcteur:ollama-profiles:v1', JSON.stringify([{
      id: 'historique', name: 'Ma configuration', mode: 'single', updatedAt: '2026-12-03',
      configuration: { endpoint: 'http://laboratoire.local:11434', apiKey: 'ne-pas-copier', apiCompatible: false,
        visionModel: model, analysisModel: model, generativeModel: model, diagnosticStrategy: 'single',
        secondAnalysisModel: '', arbitratorModel: '', analysisThinking: false, correctionMethod: 'generative',
        criterionByCriterion: true, analysisTemperature: .25 },
    }]));
  }, model);
  await page.route('http://localhost:11434/**', async route => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': '*' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    return route.fulfill({ headers, json: { models: [{ name: model }], capabilities: ['completion', 'vision'] } });
  });
  const readPublications = () => page.evaluate(() => JSON.parse(localStorage.getItem('companion:radar-promotions:v1') ?? '[]'));
  const readActive = () => page.evaluate(() => JSON.parse(localStorage.getItem('companion:correction-ai:v1')!).assignments?.standard?.at(-1)?.revision);
  async function manage() {
    await page.getByRole('button', { name: 'Gérer les configurations' }).click();
    return page.getByRole('dialog', { name: 'Gérer les configurations IA' });
  }
  async function promote(activate: boolean) {
    await page.getByRole('button', { name: 'Promouvoir Ma configuration' }).click();
    const dialog = page.getByRole('dialog', { name: 'Promouvoir la configuration IA' });
    await expect(dialog.getByLabel('Catégorie de correction')).toHaveValue('standard');
    await expect(dialog).toContainText('sans mesure Radar');
    const toggle = dialog.getByRole('switch', { name: /Activer dans Correction/ });
    await expect(toggle).not.toBeChecked();
    if (activate) await toggle.click();
    await dialog.getByRole('button', { name: 'Confirmer la promotion' }).click();
    await expect(page.getByRole('dialog', { name: 'Gérer les configurations IA' }).getByRole('status')).toContainText(
      activate ? 'promue et activée' : 'promue vers Correction',
    );
  }
  await page.goto('/');
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  await openCustomTests(page);
  const manager = await manage();
  await promote(true);
  const first = (await readPublications())[0];
  expect(first).toMatchObject({ score: null, runs: 0, configurationId: 'historique', profile: { parameters: { temperature: .25 } } });
  expect(JSON.stringify(first)).not.toMatch(/laboratoire\.local|ne-pas-copier/);
  expect(await readActive()).toBe(first.id);

  await manager.getByRole('button', { name: 'Modifier', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'Créer ou modifier une configuration IA' });
  await editor.getByText('Paramètres experts', { exact: true }).click();
  await editor.getByLabel('Température', { exact: true }).fill('0.63');
  await editor.getByRole('button', { name: /Enregistrer.*configuration/i }).click();
  await expect(editor).toHaveCount(0);
  expect(await readPublications()).toEqual([first]);
  expect(await readActive()).toBe(first.id);

  await manage();
  await promote(false);
  const [preserved, next] = await readPublications();
  expect(preserved.profile).toEqual(first.profile);
  expect(next).toMatchObject({ version: 2, profile: { parameters: { temperature: .63 } } });
  expect(await readActive()).toBe(first.id);
  await manager.getByRole('button', { name: 'Terminer' }).click();
  await page.getByRole('button', { name: 'Réglages IA' }).click();
  const panel = page.locator('#teacher-ai-settings-panel');
  await panel.getByText('Profil de correction', { exact: true }).click();
  const biology = panel.getByRole('region', { name: 'Biologie classique' });
  await expect(biology.getByText('Profil actif · Laboratoire')).toBeVisible();
  await expect(biology.getByRole('paragraph').filter({ hasText: 'Ma configuration · modele-local · v1 · Configuration directe' })).toBeVisible();
  await expect(biology.getByRole('option', { name: /v2 · Configuration directe/ })).toHaveCount(1);
});
