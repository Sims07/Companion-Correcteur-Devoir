import { expect, test } from '@playwright/test';
import { openActiveAssignment } from './helpers/teacher-workspace';

const rubric = { title: 'Barème expérimental', criteria: [{
  id: 'cell', title: 'Membrane', description: 'Décrire les échanges.', maxPoints: 2,
}] };

test('runs an isolated campaign, publishes and adopts an execution version explicitly', async ({ page }) => {
  await page.addInitScript(testRubric => {
    if (sessionStorage.getItem('lab-publication-fixture')) return;
    sessionStorage.setItem('lab-publication-fixture', 'true');
    localStorage.setItem('companion:correction-ai:v1', JSON.stringify({
      primary: { provider: 'ollama', address: 'http://localhost:11434', model: 'test:4b', token: '' }, adopted: [],
    }));
    localStorage.setItem('companion-correcteur:ollama-configuration:v1', JSON.stringify({
      endpoint: 'http://localhost:11434', visionModel: 'test:4b', analysisModel: 'test:4b', analysisTemperature: 0.1,
    }));
    localStorage.setItem('companion-correcteur:assignments:v1', JSON.stringify([{
      id: 'assignment-default', title: 'Devoir officiel', question: 'Quel est le rôle de la membrane ?',
      correctionMode: 'integrated', rubric: { ...testRubric, title: 'Barème officiel' },
    }]));
  }, rubric);

  let releaseFirstCall!: () => void;
  const holdFirstCall = new Promise<void>(resolve => { releaseFirstCall = resolve; });
  let calls = 0;
  let block = true;
  let fail = false;
  const temperatures: Array<number | undefined> = [];
  await page.route('http://localhost:11434/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/tags') return route.fulfill({ json: { models: [{ name: 'test:4b' }] } });
    if (path === '/api/show') return route.fulfill({ json: { capabilities: ['completion', 'vision'] } });
    if (path !== '/api/chat') return route.fulfill({ status: 404, body: '{}' });
    const body = route.request().postDataJSON();
    if (!body.stream) return route.fulfill({ json: { message: { content: 'OK' } } });
    calls += 1;
    if (block) await holdFirstCall;
    if (fail) return route.fulfill({ status: 400, json: { error: 'Essai simulé indisponible' } }).catch(() => undefined);
    const reading = body.messages.some((message: { images?: string[] }) => message.images?.length);
    if (!reading) temperatures.push(body.options?.temperature);
    const criterion = { criterionId: 'cell', points: 2, rationale: 'Elle régule les échanges.',
      evidence: 'La membrane contrôle les échanges', confidence: 'high', annotationSuggestion: '' };
    const content = reading ? 'La membrane contrôle les échanges.' : JSON.stringify({
      ...criterion, summary: 'Réponse complète', finalScore: 2, questionsForTeacher: [], criteria: [criterion],
    });
    return route.fulfill({ contentType: 'application/x-ndjson', body: JSON.stringify({ message: { content }, done: true }) + '\n' }).catch(() => undefined);
  });

  await page.goto('/#/evaluation/custom/experimental/protocols');
  const lab = page.getByRole('region', { name: 'Correction expérimentale' });
  await lab.getByLabel('Sujet ou consigne').fill('Quel est le rôle de la membrane ?');
  await lab.getByLabel('Importer le barème').setInputFiles({
    name: 'bareme.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(rubric)),
  });
  const imageBase = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jxioAAAAASUVORK5CYII=', 'base64');
  for (const index of [1, 2]) {
    const buffer = index === 1 ? imageBase : await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 3;
      canvas.height = 3;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#db72bb';
      ctx.fillRect(0, 0, 3, 3);
      return canvas.toDataURL().split(',')[1];
    }).then(base64 => Buffer.from(base64, 'base64'));
    await lab.getByLabel('Ajouter une copie de test (toutes ses pages)').setInputFiles({
      name: 'copie-' + index + '.png', mimeType: 'image/png', buffer,
    });
    await lab.getByText('Copie de test ' + index + ' · 1 page(s) · Notes de référence', { exact: true }).click();
    await lab.getByLabel('Copie ' + index + ' · Membrane', { exact: true }).fill('2');
  }
  await lab.getByLabel('Répétitions par copie').selectOption('2');
  await lab.getByLabel('Moteur d’inférence et version').fill('Ollama test');
  await lab.getByLabel('Quantification du modèle').fill('Q4');
  await lab.getByLabel('Copies de classe distinctes').check();
  const launch = lab.getByRole('button', { name: 'Lancer la correction expérimentale' });
  await launch.dblclick();
  await expect(launch).toBeDisabled();
  await expect.poll(() => calls).toBe(1);
  await page.getByRole('button', { name: 'Campagnes', exact: true }).click();
  await page.getByRole('button', { name: 'Correction expérimentale', exact: true }).click();
  await expect(lab.getByRole('status')).toContainText('Essai 1/4');
  await lab.getByRole('button', { name: 'Arrêter l’expérience' }).click();
  await expect(lab.getByRole('status')).toContainText('Expérience interrompue');
  block = false;
  releaseFirstCall();

  fail = true;
  await launch.click();
  await expect(lab.getByText('Les références et les seuils de validation ne sont pas atteints.')).toBeVisible();
  fail = false;
  await launch.click();
  await expect(lab.getByText('Seuils de validation atteints.', { exact: true })).toBeVisible();
  await expect(lab.getByRole('status')).toContainText('Campagne terminée et enregistrée.');
  await page.getByRole('button', { name: 'Profils d’exécution', exact: true }).click();
  const profiles = page.getByRole('region', { name: 'Profils d’exécution' });
  await profiles.getByLabel('Nom du profil').fill('Biologie témoin');
  await profiles.getByRole('button', { name: 'Créer le brouillon' }).click();
  for (const action of ['Déclarer expérimental', 'Proposer à la validation', 'Valider ce profil', 'Publier vers Correction']) {
    await profiles.getByRole('button', { name: action }).click();
  }
  await expect(profiles.getByRole('heading', { name: 'Biologie témoin · v1 · Publié' })).toBeVisible();
  const revision = (await profiles.locator('code').textContent())!;
  const teacherState = await page.evaluate(() => ({
    operational: JSON.parse(localStorage.getItem('companion:correction-ai:v1') ?? '{}'),
    assignments: JSON.parse(localStorage.getItem('companion-correcteur:assignments:v1') ?? '[]'),
  }));
  expect(teacherState.operational.adopted).toEqual([]);
  expect(teacherState.assignments[0].rubric.title).toBe('Barème officiel');

  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: 'Mes devoirs', exact: true }).click();
  await openActiveAssignment(page);
  await page.getByRole('button', { name: 'Réglages IA' }).click();
  const settings = page.getByRole('region', { name: 'Réglages de l’intelligence artificielle' });
  await settings.getByText('Profil de correction', { exact: true }).click();
  await expect(settings.getByText('Profil actif · Standard')).toBeVisible();
  await settings.getByLabel('Version publiée par le Laboratoire').fill(revision);
  await settings.getByRole('button', { name: 'Adopter cette version' }).click();
  await expect(settings.getByText('Version adoptée pour les prochaines corrections.')).toBeVisible();
  await page.getByRole('button', { name: 'Terminé', exact: true }).click();
  await page.locator('#copy-files').setInputFiles({ name: 'nouvelle.png', mimeType: 'image/png', buffer: imageBase });
  await page.getByRole('button', { name: 'Corriger', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Vérification de la copie' }).getByText('2 / 2', { exact: true })).toBeVisible();
  expect(temperatures.at(-1)).toBe(0.1);

  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: 'Laboratoire' }).click();
  await page.getByRole('button', { name: 'Profils d’exécution', exact: true }).click();
  await profiles.getByRole('button', { name: 'Révoquer cette version' }).click();
  await expect(profiles.getByRole('heading', { name: 'Biologie témoin · v1 · Révoqué' })).toBeVisible();
});
