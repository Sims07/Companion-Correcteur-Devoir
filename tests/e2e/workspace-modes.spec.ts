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
    provider: 'openai-compatible', method: 'generative', protocol: 'contract', caseId,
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
  await expect(nav).toHaveCount(0);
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

for (const withDecision of [false, true]) {
  test(`a fresh installation corrects a copy using ${withDecision ? 'a separate decision model' : 'one local model'}`, async ({ page }) => {
    await page.addInitScript(() => {
      if (sessionStorage.getItem('fresh-teacher-fixture')) return;
      sessionStorage.setItem('fresh-teacher-fixture', 'true');
      localStorage.removeItem('companion:workspace-visibility:v1');
    });
    const calls: string[] = [];
    let discovery = 0;
    let releaseCatalogue!: () => void;
    const catalogue = new Promise<void>(resolve => { releaseCatalogue = resolve; });
    await page.route('http://localhost:1234/**', async route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/v1/models') {
        discovery++;
        if (discovery === 1) await catalogue;
        return route.fulfill({ json: { models: [{ type: 'llm', capabilities: { vision: true }, key: 'local:4b' }] } }).catch(() => undefined);
      }
      if (path !== '/v1/chat/completions') return route.fulfill({ status: 404, body: '{}' });
      const { model, stream, messages } = route.request().postDataJSON();
      if (!stream) return route.fulfill({ json: { choices: [{ message: { content: 'OK' } }] } });
      calls.push(model);
      const criterion = { criterionId: 'membrane', points: 2, rationale: 'Le contrôle des échanges est identifié.',
        evidence: 'La membrane contrôle les échanges', confidence: 'high' };
      const content = messages.some((message: { content: unknown }) => Array.isArray(message.content) && message.content.some(part => part.type === 'image_url'))
        ? 'La membrane contrôle les échanges avec le milieu.' : JSON.stringify({
          ...criterion, summary: 'Réponse correcte', questionsForTeacher: [], finalScore: 2, criteria: [criterion],
        });
      return route.fulfill({ contentType: 'text/event-stream', body: 'data: ' + JSON.stringify({ choices: [{ delta: { content }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n' });
    });
    const decisions: string[] = [];
    if (withDecision) await page.route('http://localhost:11435/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/tags') return route.fulfill({ json: { models: [{ name: 'tev1:4b' }] } });
      if (path === '/api/show') return route.fulfill({ json: { capabilities: ['completion'] } });
      if (path !== '/v1/systemone') return route.fulfill({ status: 404, json: {} });
      const { model, questions, images } = route.request().postDataJSON();
      expect(images).toBeUndefined();
      decisions.push(model);
      const answers = Object.fromEntries(Object.keys(questions).map(key => {
        const choice = key === 'alignment' ? 'aligned' : key === 'score' ? '2' : key.startsWith('support') ? 'supported' : 'present';
        return [key, { type: 'choice', choice, probabilities: { [choice]: .99 }, confidence: .95 }];
      }));
      return route.fulfill({ json: { model, answers } });
    });
    await page.goto('/');
    const nav = page.getByRole('navigation', { name: 'Navigation principale' });
    await expect(nav).toHaveCount(0);
    await page.reload();
    await expect(nav).toHaveCount(0);
    const initialSettings = await openSettings(page);
    await initialSettings.getByRole('button', { name: 'Réglages IA' }).click();
    const panel = page.getByRole('region', { name: 'Réglages de l’intelligence artificielle' });
    const connect = panel.getByRole('button', { name: 'Tester la connexion' });
    await connect.dblclick();
    await expect(panel.getByRole('button', { name: 'Connexion en cours…' })).toBeDisabled();
    await expect.poll(() => discovery).toBe(1);
    await panel.getByRole('button', { name: 'Arrêter', exact: true }).click();
    await expect(panel.getByRole('status')).toContainText('Test de connexion interrompu');
    releaseCatalogue();
    await connect.click();
    await panel.getByLabel('Modèle principal').selectOption('local:4b');
    if (withDecision) {
      await panel.getByRole('switch', { name: 'Mode expert' }).check();
      const group = panel.getByRole('group', { name: 'Modèle décisionnel facultatif' });
      await group.getByRole('switch', { name: 'Modèle décisionnel facultatif' }).check();
      await group.getByRole('switch', { name: 'Utiliser une autre connexion' }).check();
      await group.getByLabel('Adresse du serveur').fill('http://localhost:11435');
      await group.getByLabel('Modèle décisionnel', { exact: true }).fill('tev1:4b');
      await panel.getByRole('switch', { name: 'Mode expert' }).uncheck();
    }
    await expect(panel.getByText('Paramètres experts')).toHaveCount(0);
    await expect(panel.getByLabel('Raisonnement')).toHaveCount(0);
    await page.getByRole('button', { name: 'Terminé', exact: true }).click();
    await page.evaluate(() => localStorage.setItem('companion-correcteur:assignments:v1', JSON.stringify([{
      id: 'assignment-default', title: 'Biologie cellulaire', question: 'Quel est le rôle de la membrane ?',
      correctionMode: 'integrated', rubric: { title: 'Membrane', criteria: [{
        id: 'membrane', title: 'Fonction de la membrane', description: 'Décrire les échanges.', maxPoints: 2,
      }] },
    }])));
    await page.reload();
    await openActiveAssignment(page, 'Biologie cellulaire');
    await page.locator('#copy-files').setInputFiles({
      name: 'copie-test.png', mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jxioAAAAASUVORK5CYII=', 'base64'),
    });
    await page.getByRole('button', { name: 'Corriger', exact: true }).click();
    if (withDecision) {
      await expect.poll(() => decisions).toEqual(['tev1:4b']);
      await expect(page.getByRole('region', { name: 'Vérification de la copie' })).toBeVisible();
    } else {
      await expect(page.getByRole('region', { name: 'Vérification de la copie' }).getByText('2 / 2', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Valider et passer à la suivante' })).toBeEnabled();
      expect(calls.length).toBeGreaterThanOrEqual(2);
    }
    expect(new Set(calls)).toEqual(new Set(['local:4b']));

    const settings = await openSettings(page);
    await settings.getByRole('switch', { name: 'Mode Laboratoire' }).check();
    await settings.getByRole('button', { name: 'Fermer la fenêtre' }).click();
    await expect(nav.getByRole('button', { name: 'Laboratoire' })).toBeVisible();
    await page.getByRole('button', { name: 'Réglages IA' }).click();
    await expect(panel.getByLabel('Modèle principal')).toHaveValue('local:4b');
    await expect(panel.getByLabel('Raisonnement')).toHaveCount(0);
  });
}
