import { completionFixture } from './helpers/chatCompletions.ts';
import { expect, test } from '@playwright/test';
import { openActiveAssignment } from './helpers/teacher-workspace';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jxioAAAAASUVORK5CYII=', 'base64');

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.setItem('companion-correcteur:auto-background-correction:v1', 'false');
    localStorage.setItem('companion-correcteur:ollama-configuration:v1', JSON.stringify({
      endpoint: 'http://localhost:1234/v1/chat/completions', apiCompatible: true, visionModel: 'vision:4b', analysisModel: 'analysis:4b',
    }));
  });
  await page.reload();
  await openActiveAssignment(page);
  await page.getByRole('tab', { name: /Copies/ }).click();
});

test('the only overview intake handles one multipage copy without splitting its photos', async ({ page }) => {
  const addButton = page.locator('.copy-overview-heading').getByRole('button', { name: /Ajouter des copies/ });
  await expect(addButton).toHaveAttribute('aria-expanded', 'false');
  await addButton.click();
  await expect(addButton).toHaveCount(0);
  const panel = page.locator('#teacher-copy-intake');
  await expect(panel).toBeVisible();
  await panel.getByRole('radio', { name: /Plusieurs fichiers pour une copie/ }).check();
  await panel.getByLabel('Nom de l’étudiant (facultatif)').fill('Étudiant exemple');
  await panel.locator('#teacher-copy-intake-files').setInputFiles([
    { name: 'page-1.png', mimeType: 'image/png', buffer: png },
    { name: 'page-2.png', mimeType: 'image/png', buffer: png },
  ]);
  await page.getByRole('button', { name: 'Ajouter sans corriger' }).click();
  const card = page.locator('.copy-overview-grid .correction-series-card');
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('Étudiant exemple');
  await expect(card).toContainText('2 pages');
  await expect(card).not.toContainText('2 page(s)');
  await expect(page.getByRole('button', { name: /En attente/ })).toContainText('1');
  await expect(panel).toHaveCount(0);
  await expect(card).toHaveCount(1);
});

test('multiple files become separate copies and the active follow-up summarizes the workload', async ({ page }) => {
  await page.locator('.copy-overview-heading').getByRole('button', { name: /Ajouter des copies/ }).click();
  await expect(page.getByRole('radio', { name: /Un fichier par copie/ })).toBeChecked();
  await page.locator('#teacher-copy-intake-files').setInputFiles([
    { name: 'etudiant-1.png', mimeType: 'image/png', buffer: png },
    { name: 'etudiant-2.png', mimeType: 'image/png', buffer: png },
  ]);
  await page.getByRole('button', { name: 'Ajouter sans corriger' }).click();
  await expect(page.locator('.copy-overview-grid .correction-series-card')).toHaveCount(2);
  const summary = page.getByRole('group', { name: 'Filtrer les copies' });
  await expect(summary).toContainText('À vérifier');
  await expect(summary).toContainText('Corrigées');
  await expect(page.getByRole('button', { name: /En attente/ })).toContainText('2');
  await expect(page.locator('.teacher-copy-pages-details')).toBeVisible();
  const pages = page.locator('.teacher-copy-pages-details');
  if ((await pages.getAttribute('open')) === null) await pages.locator('summary').click();
  await expect(page.locator('.batch-copy-page-preview')).toHaveCount(2);
});

test('a teacher can cancel or confirm removing one imported copy without affecting the others', async ({ page }) => {
  await page.locator('.copy-overview-heading').getByRole('button', { name: /Ajouter des copies/ }).click();
  await page.locator('#teacher-copy-intake-files').setInputFiles([
    { name: 'etudiant-a.png', mimeType: 'image/png', buffer: png },
    { name: 'etudiant-b.png', mimeType: 'image/png', buffer: png },
  ]);
  await page.getByRole('button', { name: 'Ajouter sans corriger' }).click();
  const cards = page.locator('.copy-overview-grid .correction-series-card');
  await expect(cards).toHaveCount(2);
  const first = cards.filter({ hasText: 'etudiant-a.png' });
  const remove = first.getByRole('button', { name: 'Retirer la copie « etudiant-a.png »' });

  await remove.click();
  const confirmation = page.getByRole('dialog', { name: 'Retirer cette copie ?' });
  await expect(confirmation).toBeVisible();
  await expect(confirmation).toContainText('etudiant-a.png');
  await expect(confirmation).toContainText('1 page(s)');
  await page.keyboard.press('Escape');
  await expect(confirmation).toHaveCount(0);
  await expect(cards).toHaveCount(2);
  await remove.click();
  await confirmation.getByRole('button', { name: 'Retirer la copie' }).click();
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('etudiant-b.png');
  await expect(page.getByRole('button', { name: /En attente/ })).toContainText('1');
  await expect(page.getByRole('status').filter({ hasText: 'a été retirée du devoir' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Suivi des copies' })).toBeVisible();
  await expect(page.locator('.copy-overview-grid .correction-series-card')).toHaveCount(1);
  await expect(page.locator('.copy-overview-grid .correction-series-card')).toContainText('etudiant-b.png');
});

test('the overview opens a large page viewer and persists multipage orientation after closing it', async ({ page }) => {
  const source = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 8;
    canvas.height = 4;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D unavailable');
    context.fillStyle = '#174f78';
    context.fillRect(0, 0, 8, 4);
    return canvas.toDataURL('image/png').split(',')[1];
  });

  await page.locator('.copy-overview-heading').getByRole('button', { name: /Ajouter des copies/ }).click();
  const intake = page.locator('#teacher-copy-intake');
  await intake.getByRole('radio', { name: /Plusieurs fichiers pour une copie/ }).check();
  await intake.getByLabel('Nom de l’étudiant (facultatif)').fill('Étudiant exemple');
  await intake.locator('#teacher-copy-intake-files').setInputFiles([
    { name: 'copie-page-1.png', mimeType: 'image/png', buffer: Buffer.from(source, 'base64') },
    { name: 'copie-page-2.png', mimeType: 'image/png', buffer: Buffer.from(source, 'base64') },
  ]);
  await page.getByRole('button', { name: 'Ajouter sans corriger' }).click();
  await expect(page.locator('.copy-overview-grid .correction-series-card')).toHaveCount(1);

  await expect(page.locator('.teacher-copy-pages-details')).toHaveAttribute('open', '');
  const preview = page.locator('.batch-copy-page-preview').first();
  const openViewer = preview.getByRole('button', { name: 'Agrandir la page 1 de Étudiant exemple' });
  await expect(openViewer).toBeVisible();
  await openViewer.click();

  const viewer = page.locator('dialog.ds-dialog--viewer');
  await expect(viewer).toHaveAttribute('aria-label', 'Visualiseur de la page 1');
  await expect(viewer).toContainText('Page 1 / 2');
  const viewerBounds = await viewer.boundingBox();
  expect(viewerBounds!.height).toBeGreaterThan(200);
  await expect(viewer.getByRole('button', { name: 'Fermer le visualiseur' })).toBeInViewport();
  await expect(viewer.getByRole('button', { name: 'Page suivante' })).toBeInViewport();
  const image = viewer.getByRole('img', { name: 'Page 1 agrandie' });
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => [element.naturalWidth, element.naturalHeight])).toEqual([8, 4]);
  await viewer.getByRole('button', { name: 'Tourner l’image à droite de 90 degrés' }).click();
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => [element.naturalWidth, element.naturalHeight])).toEqual([4, 8]);
  await expect(viewer).toContainText('Tournée de 90°');

  await viewer.getByRole('button', { name: 'Zoomer', exact: true }).click();
  await expect(viewer.getByText('125 %')).toBeVisible();
  await viewer.getByRole('button', { name: 'Page suivante' }).click();
  await expect(viewer).toHaveAttribute('aria-label', 'Visualiseur de la page 2');
  await expect(viewer).toContainText('Page 2 / 2');
  await expect(viewer.getByText('100 %')).toBeVisible();
  await viewer.getByRole('button', { name: 'Page précédente' }).click();
  await expect(viewer).toContainText('Tournée de 90°');
  await viewer.getByRole('button', { name: 'Fermer le visualiseur' }).click();
  await expect(viewer).toHaveCount(0);

  await page.reload();
  await openActiveAssignment(page);
  await page.getByRole('tab', { name: /Copies/ }).click();
  await page.locator('.teacher-copy-pages-details summary').click();
  const savedPreview = page.locator('.batch-copy-page-preview').first();
  await expect(savedPreview).toContainText('tournée de 90°');
  await expect.poll(() => savedPreview.locator('img').evaluate((element: HTMLImageElement) => [element.naturalWidth, element.naturalHeight])).toEqual([4, 8]);
});

test('five photos can be ordered before import and stay waiting after reload', async ({ page }) => {
  let generations = 0;
  await page.route('http://localhost:1234/v1/chat/completions', async rawRoute => {
  const route = completionFixture(rawRoute);
  if (new URL(route.request().url()).pathname === '/v1/models') return route.fulfill({ json: { data: [] } });
    generations += 1;
    await route.abort();
  });
  await page.locator('.copy-overview-heading').getByRole('button', { name: /Ajouter des copies/ }).click();
  const intake = page.locator('#teacher-copy-intake');
  await intake.getByRole('radio', { name: /Plusieurs fichiers pour une copie/ }).check();
  await intake.getByLabel('Nom de l’étudiant (facultatif)').fill('Copie de cinq pages');
  await intake.locator('#teacher-copy-intake-files').setInputFiles([2, 1, 3, 4, 5].map(number => ({
    name: `photo-${number}.png`, mimeType: 'image/png', buffer: png,
  })));
  await expect(intake.getByText('5 fichiers → 1 copie')).toBeVisible();
  await expect(page.locator('.copy-overview-grid .correction-series-card')).toHaveCount(0);
  await intake.getByRole('button', { name: 'Remonter photo-1.png' }).click();
  await expect(intake.getByRole('list', { name: 'Ordre des fichiers de la copie' }).getByRole('listitem'))
    .toHaveText([/1\. photo-1/, /2\. photo-2/, /3\. photo-3/, /4\. photo-4/, /5\. photo-5/]);
  await page.getByRole('button', { name: 'Ajouter sans corriger' }).click();
  await expect(page.locator('.copy-overview-grid .correction-series-card')).toContainText('5 pages');
  await page.evaluate(() => localStorage.setItem('companion-correcteur:auto-background-correction:v1', 'true'));
  await page.reload();
  await expect(page.locator('.copy-overview-grid .correction-series-card')).toContainText('En attente');
  const pages = page.locator('.teacher-copy-pages-details');
  if ((await pages.getAttribute('open')) === null) await pages.locator('summary').click();
  await page.getByRole('button', { name: 'Agrandir la page 1 de Copie de cinq pages' }).click();
  await expect(page.getByRole('dialog')).toContainText('photo-1.png');
  expect(generations).toBe(0);
});
