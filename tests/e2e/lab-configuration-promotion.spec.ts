import { completionFixture } from './helpers/chatCompletions.ts';
import { expect, test } from '@playwright/test';
import { openCustomTests } from './helpers/evaluation-models.ts';

test('a configuration is promoted without a Radar run and editing it cannot change the active revision', async ({page}) => {
  const model = 'modele-local';
  await page.addInitScript(model => {
    if (sessionStorage.getItem('configuration-promotion-seeded')) return;
    sessionStorage.setItem('configuration-promotion-seeded','true');
    localStorage.setItem('companion:correction-ai:v1', JSON.stringify({
      primary: { provider: 'compatible', model, address: 'http://localhost:1234', token: '' }, adopted: [],
    }));
    localStorage.setItem('companion-correcteur:ollama-profiles:v1', JSON.stringify([{
      id: 'historique', name: 'Ma configuration', mode: 'single', updatedAt: '2026-12-03',
      configuration: { endpoint: 'http://laboratoire.local:1234/v1/chat/completions', apiKey: 'ne-pas-copier', apiCompatible: true,
        visionModel: model, analysisModel: model, generativeModel: model, diagnosticStrategy: 'single',
        secondAnalysisModel: '', arbitratorModel: '', analysisThinking: false, correctionMethod: 'generative',
        criterionByCriterion: true, analysisTemperature: .25 },
    }]));
  }, model);
  await page.route('http://localhost:1234/**', async rawRoute => {
  const route = completionFixture(rawRoute);
  if (new URL(route.request().url()).pathname === '/v1/models') return route.fulfill({ json: { data: [{ id: model }] } });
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
  await panel.getByRole('switch', { name: 'Mode expert' }).check();
  await panel.getByText('Profil de correction', { exact: true }).click();
  const biology = panel.getByRole('region', { name: 'Biologie classique' });
  await expect(biology.getByText('Profil actif · Laboratoire')).toBeVisible();
  await expect(biology.getByRole('paragraph').filter({ hasText: 'Ma configuration · modele-local · v1 · Configuration directe' })).toBeVisible();
  await expect(biology.getByRole('option', { name: /v2 · Configuration directe/ })).toHaveCount(1);
});

test('une sonde hybride lente peut activer le profil après 20 secondes, mais pas après la limite', async ({ page }) => {
  const model = 'qwen/qwen3.8-27b';
  const address = 'http://localhost:1234/v1/responses';
  await page.addInitScript(({ model, address }) => {
    localStorage.setItem('companion:correction-ai:v1', JSON.stringify({
      primary: { provider: 'lmstudio', model, address, token: '' }, adopted: [],
    }));
    localStorage.setItem('companion-correcteur:ollama-profiles:v1', JSON.stringify([{
      id: 'cold-qwen', name: 'Qwen hybride', mode: 'single', updatedAt: '2026-12-04',
      configuration: { endpoint: address, apiKey: '', apiCompatible: true,
        visionModel: model, analysisModel: model, generativeModel: model, diagnosticStrategy: 'single',
        secondAnalysisModel: '', arbitratorModel: '', analysisThinking: false, correctionMethod: 'generative',
        criterionByCriterion: true, hybridVisualChoice: true, diagramGranularity: 'subcriterion' },
    }]));
  }, { model, address });
  const releases: Array<() => void> = [];
  await page.route('http://localhost:1234/**', async route => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': '*' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (route.request().method() === 'GET') return route.fulfill({ headers, json: { data: [{ id: model }] } });
    expect(route.request().url()).toBe(address);
    expect(route.request().postDataJSON()).toMatchObject({ model, max_output_tokens: 1 });
    await new Promise<void>(resolve => releases.push(resolve));
    await route.fulfill({ headers, json: { status: 'completed', output_text: 'A' } }).catch(() => {});
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  await openCustomTests(page);
  await page.getByRole('button', { name: 'Gérer les configurations' }).click();
  const manager = page.getByRole('dialog', { name: 'Gérer les configurations IA' });
  await manager.getByRole('button', { name: 'Promouvoir Qwen hybride' }).click();
  const promotion = page.getByRole('dialog', { name: 'Promouvoir la configuration IA' });
  await promotion.getByLabel('Catégorie de correction').selectOption('diagram');
  await promotion.getByRole('button', { name: 'Confirmer la promotion' }).click();
  await expect(manager.getByRole('status')).toContainText('promue vers Correction');
  await manager.getByRole('button', { name: 'Terminer' }).click();
  await page.getByRole('button', { name: 'Réglages IA' }).click();
  const panel = page.locator('#teacher-ai-settings-panel');
  await panel.getByRole('switch', { name: 'Mode expert' }).check();
  await panel.getByText('Profil de correction', { exact: true }).click();
  const diagram = panel.getByRole('region', { name: 'Schémas scientifiques', exact: true });
  const choices = diagram.getByLabel('Version publiée par le Laboratoire');
  const activate = diagram.getByRole('button', { name: 'Activer cette méthode' });
  await expect(choices.getByRole('option', { name: /Qwen hybride/ })).toHaveCount(1);
  await choices.selectOption({ index: 1 });
  await page.clock.install();
  await activate.click();
  await expect.poll(() => releases.length).toBe(1);
  await page.clock.fastForward(61_000);
  await expect(panel.getByText(/Le serveur n’a pas confirmé le modèle après 60 secondes/)).toBeVisible();
  releases[0]!();
  await expect(diagram.getByText('Profil actif · Standard')).toBeVisible();

  await activate.click();
  await expect.poll(() => releases.length).toBe(2);
  await page.clock.fastForward(55_000);
  await expect(diagram.getByRole('button', { name: 'Vérification en cours…' })).toBeDisabled();
  releases[1]!();
  await expect(diagram.getByText('Profil actif · Laboratoire')).toBeVisible();
});
