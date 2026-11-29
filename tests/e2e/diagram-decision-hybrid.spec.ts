import { expect, test, type Page } from '@playwright/test';
import { defaultAiModelConfiguration } from '../../src/shared/domain/aiModelProfiles.ts';
import { readFile } from 'node:fs/promises';
import { openActiveAssignment } from './helpers/teacher-workspace';

const configuration = {
  ...defaultAiModelConfiguration, endpoint: 'http://localhost:1234/v1/responses', apiCompatible: true,
  correctionMethod: 'generative' as const, analysisModel: 'qwen-demo', criterionConcurrency: 8 as const,
};

async function installProfile(page: Page) {
  await page.addInitScript((config) => {
    localStorage.setItem('companion-correcteur:ollama-profiles:v1', JSON.stringify([{
      id: 'qwen-hybrid', name: 'Qwen hybride', mode: 'single', updatedAt: '2026-11-29T12:00:00Z', configuration: config,
    }]));
    localStorage.setItem('companion-correcteur:evaluation-selected-profiles:v1', JSON.stringify(['qwen-hybrid']));
  }, configuration);
}

async function openLab(page: Page) {
  const views = page.getByRole('navigation', { name: 'Espaces de l’évaluation' });
  await views.getByRole('button', { name: 'Tests', exact: true }).click();
  await page.getByRole('group', { name: 'Parcours de test' }).getByRole('button', { name: /Schémas scientifiques/ }).click();
  const lab = page.getByRole('region', { name: 'Protocole schémas scientifiques' });
  await lab.getByLabel(/Méthode de correction scientifique à tester/).selectOption('direct-image-decision-hybrid-zoom');
  return lab;
}

test('le Radar et le Laboratoire proposent la méthode hybride sans logprobs et exécutent les décisions à ×8', async ({ page }) => {
  test.setTimeout(65_000);
  await installProfile(page);
  let active = 0, peak = 0, decisions = 0, generations = 0;
  const bodies: Record<string, unknown>[] = [];
  let releaseFirstWave: () => void = () => {};
  const firstWave = new Promise<void>(resolve => { releaseFirstWave = resolve; });
  await page.route('http://localhost:1234/**', async route => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*',
      'access-control-allow-methods': 'GET,POST,OPTIONS' };
    const request = route.request();
    if (request.method() === 'OPTIONS') { await route.fulfill({ status: 204, headers }); return; }
    if (request.method() === 'GET') {
      await route.fulfill({ status: 200, headers, json: { data: [{ id: 'qwen-demo' }] } });
      return;
    }
    const body = request.postDataJSON();
    const decision = body.max_output_tokens === 1 && body.input?.[0]?.content?.some((part: { type: string }) => part.type === 'input_image');
    if (decision) {
      decisions++;
      bodies.push(body);
      peak = Math.max(peak, ++active);
      if (decisions === 8) releaseFirstWave();
      await firstWave;
      active--;
    } else if (body.max_output_tokens !== 1) {
      generations++;
    }
    await route.fulfill({ status: 200, headers, json: { id: 'resp-test', status: 'completed', output_text: decision ? 'A' : 'OK' } });
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Évaluer les modèles' }).click();
  const radar = page.getByRole('region', { name: 'Tableau de bord des radars' });
  await radar.getByRole('article', { name: 'Schémas scientifiques' }).getByRole('button', { name: 'Analyse des méthodes' }).click();
  const radarMethod = page.getByLabel(/Méthode du prochain essai/);
  await radarMethod.selectOption('direct-image-decision-hybrid-zoom');
  await expect(page.getByRole('button', { name: 'Évaluer avec cette méthode' })).toBeEnabled();

  const lab = await openLab(page);
  const launch = lab.getByRole('button', { name: 'Tester les 3 schémas en un clic' });
  await launch.click();
  await expect(page.getByRole('status', { name: 'Dernière expérience lancée' })).toContainText('TEST EN COURS');
  await expect(launch).toBeDisabled();
  await expect.poll(() => decisions, { timeout: 45_000 }).toBe(57);
  await expect(page.getByText(/19 validations rapides · .* faux positifs A mesurés/).first()).toBeVisible();
  expect(peak).toBe(8);
  expect(generations).toBe(0);
  expect(bodies.every(body => !('include' in body) && !('tools' in body))).toBe(true);

  const navigation = page.getByRole('navigation', { name: 'Navigation principale' });
  await navigation.getByRole('button', { name: 'Suivi & diagnostic' }).click();
  await page.getByRole('navigation', { name: 'Détails du suivi' }).getByRole('button', { name: 'Inspecteur réseau' }).click();
  await expect(page.getByText(/décision visuelle sans logprobs/i).first()).toBeVisible();
});

test('Correction mémorise le choix expérimental et applique l’exclusivité des deux modes hybrides', async ({ page }) => {
  await page.addInitScript((config) => {
    if (!localStorage.getItem('companion-correcteur:ollama-configuration:v1'))
      localStorage.setItem('companion-correcteur:ollama-configuration:v1', JSON.stringify(config));
  }, configuration);
  await page.goto('/');
  await openActiveAssignment(page);
  await page.getByRole('button', { name: 'Configurer l’IA' }).click();
  await page.getByText('Options avancées de lecture et de correction', { exact: true }).click();
  const decision = page.locator('#ai-hybrid-visual-choice');
  const logprobs = page.locator('#ai-hybrid-logprobs');
  await expect(decision).not.toBeChecked();
  await logprobs.check();
  await decision.check();
  await expect(logprobs).not.toBeChecked();
  await page.getByRole('button', { name: 'Terminé, revenir au devoir' }).click();
  await page.reload();
  await openActiveAssignment(page);
  await page.getByRole('button', { name: 'Configurer l’IA' }).click();
  await expect(decision).toBeChecked();
});

test('un arrêt conserve la décision acquise du schéma en cours dans le rapport sans publier de note finale', async ({ page }) => {
  await installProfile(page);
  let decisions = 0;
  let unblock: () => void = () => {};
  const held = new Promise<void>(resolve => { unblock = resolve; });
  await page.route('http://localhost:1234/**', async route => {
    const request = route.request();
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*',
      'access-control-allow-methods': 'GET,POST,OPTIONS' };
    if (request.method() === 'OPTIONS') { await route.fulfill({ status: 204, headers }); return; }
    if (request.method() === 'GET') {
      await route.fulfill({ status: 200, headers, json: { data: [{ id: 'qwen-demo' }] } });
      return;
    }
    const body = request.postDataJSON();
    const decision = body.input?.[0]?.content?.some((part: { type: string }) => part.type === 'input_image');
    if (decision && ++decisions > 1) {
      await held;
      await route.abort().catch(() => {});
      return;
    }
    await route.fulfill({ status: 200, headers, json: { id: 'resp-test', status: 'completed', output_text: decision ? 'A' : 'OK' } });
  });
  try {
    await page.goto('/');
    await page.getByRole('button', { name: 'Évaluer les modèles' }).click();
    const lab = await openLab(page);
    await lab.getByRole('button', { name: 'Tester les 3 schémas en un clic' }).click();
    await expect.poll(() => decisions).toBe(9);
    await page.getByRole('status', { name: 'Dernière expérience lancée' }).getByRole('button', { name: 'Arrêter maintenant' }).click();
    const exportStrip = page.getByRole('region', { name: 'Rapports des schémas scientifiques' });
    await exportStrip.locator('summary').click();
    const downloadPromise = page.waitForEvent('download');
    await exportStrip.getByRole('button', { name: /Exporter les schémas testés/ }).click();
    const download = await downloadPromise;
    const report = JSON.parse(await readFile(await download.path(), 'utf8'));
    expect(report.cases[0].experiments[0]).toMatchObject({
      score: null, status: 'cancelled', decisionHybrid: { fastCount: 1, coverage: 1 / 19 },
    });
  } finally { unblock(); }
});
