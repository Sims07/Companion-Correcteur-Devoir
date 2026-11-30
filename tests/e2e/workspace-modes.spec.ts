import { expect, test, type Page } from '@playwright/test';
import { openActiveAssignment } from './helpers/teacher-workspace';

async function openSettings(page: Page) {
  await page.getByRole('button', { name: 'Paramètres généraux' }).click();
  return page.getByRole('dialog', { name: 'Paramètres généraux' });
}

test('legacy settings keep all tools, Teacher mode redirects old links and restores laboratory history', async ({ page }) => {
  const radarHistory = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map(caseId => ({
    id: 'legacy-biology:' + caseId, campaignId: 'legacy-campaign', model: 'legacy-biology',
    profileId: 'legacy-biology', profile: 'Profil historique',
    provider: 'ollama', method: 'generative', protocol: 'contract', caseId,
    recordedAt: '2026-11-12T19:00:00Z', status: 'success', score: 5, referenceScore: 5,
    decisions: Array.from({ length: 10 }, (_, i) => ({
      id: 'criterion-' + i, expected: i < 5 ? 1 : 0, awarded: i < 5 ? 1 : 0,
    })),
  }));
  await page.addInitScript((rows) => {
    if (sessionStorage.getItem('legacy-fixture-installed')) return;
    sessionStorage.setItem('legacy-fixture-installed', 'true');
    localStorage.setItem('companion:biology-teacher-radar:v1', JSON.stringify(rows));
    localStorage.setItem('companion-correcteur:notifications:v1', JSON.stringify([
      { id: 'correction', createdAt: new Date().toISOString(), title: 'Copie prête', message: 'À vérifier', kind: 'success', target: 'correction', read: false },
      { id: 'evaluation', createdAt: new Date().toISOString(), title: 'Campagne terminée', message: 'Résultats disponibles', kind: 'success', target: 'evaluation', read: false },
    ]));
  }, radarHistory);

  await page.goto('/#/evaluation/dashboard');
  const nav = page.getByRole('navigation', { name: 'Navigation principale' });
  const radar = page.getByRole('region', { name: 'Tableau de bord des radars' });
  await expect(nav.getByRole('button', { name: 'Laboratoire' })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('button', { name: 'Suivi & diagnostic' })).toBeVisible();
  await radar.getByLabel('Choisir un LLM').selectOption('legacy-biology');
  await expect(radar.getByRole('article', { name: 'Biologie' }).locator('.radar-home-score')).toHaveText('100 / 100');

  let settings = await openSettings(page);
  await settings.getByRole('switch', { name: 'Mode Laboratoire' }).uncheck();
  await expect(settings.getByRole('status').filter({ hasText: 'Mode actuel' })).toHaveText('Mode actuel · Professeur');
  await expect(settings.getByRole('heading', { name: 'Sauvegarde et transfert' })).toBeVisible();
  await settings.getByRole('button', { name: 'Fermer la fenêtre' }).click();
  await expect(nav.getByRole('button')).toHaveCount(1);
  await expect(page).toHaveURL(/#\/devoirs$/);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/reseau');
  await expect(page).toHaveURL(/#\/devoirs$/);
  await page.reload();
  await expect(nav.getByRole('button', { name: 'Laboratoire' })).toHaveCount(0);
  await page.getByRole('button', { name: /^Notifications/ }).click();
  await expect(page.getByRole('button', { name: /^Copie prête/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Campagne terminée/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  settings = await openSettings(page);
  await expect(settings.getByRole('switch', { name: 'Mode Laboratoire' })).not.toBeChecked();
  await settings.getByRole('switch', { name: 'Mode Laboratoire' }).check();
  await settings.getByRole('button', { name: 'Fermer la fenêtre' }).click();
  await nav.getByRole('button', { name: 'Laboratoire' }).click();
  await expect(radar.getByRole('article', { name: 'Biologie' }).locator('.radar-home-score')).toHaveText('100 / 100');
});

test('Radar and Observability can be hidden independently and survive switching modes', async ({ page }) => {
  await page.goto('/#/evaluation/dashboard');
  let settings = await openSettings(page);
  await settings.getByRole('switch', { name: 'Afficher le Radar' }).uncheck();
  await settings.getByRole('button', { name: 'Fermer la fenêtre' }).click();
  await expect(page).toHaveURL(/#\/evaluation\/campaigns$/);
  await expect(page.getByRole('button', { name: 'Radars', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Tests', exact: true })).toBeVisible();
  await page.goto('/#/evaluation/biology/configuration/biology-radar');
  await expect(page).toHaveURL(/#\/evaluation\/campaigns$/);

  await page.getByRole('button', { name: 'Suivi & diagnostic' }).click();
  settings = await openSettings(page);
  await settings.getByRole('switch', { name: 'Afficher l’Observabilité' }).uncheck();
  await settings.getByRole('switch', { name: 'Mode Laboratoire' }).uncheck();
  await settings.getByRole('switch', { name: 'Mode Laboratoire' }).check();
  await expect(settings.getByRole('switch', { name: 'Afficher le Radar' })).not.toBeChecked();
  await expect(settings.getByRole('switch', { name: 'Afficher l’Observabilité' })).not.toBeChecked();
  await settings.getByRole('button', { name: 'Fermer la fenêtre' }).click();
  await expect(page).toHaveURL(/#\/devoirs$/);
  await expect(page.getByRole('button', { name: 'Suivi & diagnostic' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Laboratoire' })).toBeVisible();
});

test('Teacher mode runs a normal local correction and displays its result', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('companion-correcteur:ollama-configuration:v1', JSON.stringify({
      endpoint: 'http://localhost:11434', apiCompatible: false,
      visionModel: 'vision:4b', analysisModel: 'analysis:4b',
    }));
    localStorage.setItem('companion-correcteur:assignments:v1', JSON.stringify([{
      id: 'assignment-default', title: 'Biologie cellulaire', question: 'Quel est le rôle de la membrane ?',
      correctionMode: 'integrated', rubric: { title: 'Membrane', criteria: [{
        id: 'membrane', title: 'Fonction de la membrane', description: 'Décrire les échanges.', maxPoints: 2,
      }] },
    }]));
  });
  const calls: string[] = [];
  await page.route('http://localhost:11434/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/tags') return route.fulfill({ json: { models: [{ name: 'vision:4b' }, { name: 'analysis:4b' }] } });
    if (path === '/api/show') return route.fulfill({ json: { capabilities: ['completion', 'vision'] } });
    if (path !== '/api/chat') return route.fulfill({ status: 404, body: '{}' });
    const { model, stream } = route.request().postDataJSON();
    if (!stream) return route.fulfill({ json: { message: { content: 'OK' } } });
    calls.push(model);
    const content = model === 'vision:4b' ? 'La membrane contrôle les échanges avec le milieu.' : JSON.stringify({
      criterionId: 'membrane', points: 2, rationale: 'Le contrôle des échanges est identifié.',
      evidence: 'La membrane contrôle les échanges', confidence: 'high',
      summary: 'Réponse correcte', questionsForTeacher: [], finalScore: 2,
      criteria: [{ criterionId: 'membrane', points: 2, rationale: 'Le contrôle des échanges est identifié.',
        evidence: 'La membrane contrôle les échanges', confidence: 'high' }],
    });
    return route.fulfill({ contentType: 'application/x-ndjson', body: JSON.stringify({ message: { content }, done: true }) + '\n' });
  });
  await page.goto('/');
  const settings = await openSettings(page);
  await settings.getByRole('switch', { name: 'Mode Laboratoire' }).uncheck();
  await settings.getByRole('button', { name: 'Fermer la fenêtre' }).click();
  await openActiveAssignment(page);
  await page.locator('#copy-files').setInputFiles({
    name: 'copie-test.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jxioAAAAASUVORK5CYII=', 'base64'),
  });
  await page.getByRole('button', { name: 'Corriger', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Vérification de la copie' }).getByText('2 / 2', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Valider et passer à la suivante' })).toBeEnabled();
  expect(calls[0]).toBe('vision:4b');
  expect(calls.filter(model => model === 'analysis:4b')).toHaveLength(1);
});
