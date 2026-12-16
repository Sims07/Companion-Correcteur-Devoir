import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { jsPDF } from 'jspdf';
import { expect, test } from '@playwright/test';
import { openActiveAssignment } from './helpers/teacher-workspace';

test('teacher rotations in the fullscreen viewer update the working copy', async ({ page }) => {
  await page.goto('/');
  await openActiveAssignment(page);
  const imageBase64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 8;
    canvas.height = 4;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D unavailable');
    context.fillStyle = '#174f78';
    context.fillRect(0, 0, 4, 4);
    context.fillStyle = '#e4a23a';
    context.fillRect(4, 0, 4, 4);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.locator('#copy-files').setInputFiles({
    name: 'page-1.png',
    mimeType: 'image/png',
    buffer: Buffer.from(imageBase64, 'base64'),
  });

  const thumbnail = page.getByRole('button', { name: 'Agrandir la page 1' });
  await expect(thumbnail).toBeVisible();
  await thumbnail.click();
  const viewer = page.getByRole('dialog', { name: 'Visualiseur de la page 1' });
  await expect(viewer).toBeVisible();
  const image = viewer.getByRole('img', { name: 'Page 1 agrandie' });
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => [element.naturalWidth, element.naturalHeight])).toEqual([8, 4]);

  await viewer.getByRole('button', { name: 'Tourner l’image à droite de 90 degrés' }).click();
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => [element.naturalWidth, element.naturalHeight])).toEqual([4, 8]);
  await expect.poll(() => thumbnail.locator('img').evaluate((element: HTMLImageElement) => [element.naturalWidth, element.naturalHeight])).toEqual([4, 8]);

  await viewer.getByRole('button', { name: 'Tourner l’image à gauche de 90 degrés' }).click();
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => [element.naturalWidth, element.naturalHeight])).toEqual([8, 4]);
  await expect.poll(() => thumbnail.locator('img').evaluate((element: HTMLImageElement) => [element.naturalWidth, element.naturalHeight])).toEqual([8, 4]);

  await viewer.getByRole('button', { name: 'Zoomer', exact: true }).click();
  await expect(viewer.getByText('125 %')).toBeVisible();
  await viewer.getByRole('button', { name: 'Fermer le visualiseur' }).click();
  await expect(viewer).toHaveCount(0);
  await thumbnail.click();
  await expect(viewer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(thumbnail).toBeFocused();
});

test('teacher can rotate each batch page manually before starting the series', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.setItem('companion-correcteur:auto-background-correction:v1', 'false');
    localStorage.setItem('companion-correcteur:ollama-configuration:v1', JSON.stringify({
      endpoint: 'https://ai.example',
      apiCompatible: true,
      apiKey: 'test-token',
      visionModel: 'vision-model',
      analysisModel: 'analysis-model',
    }));
  });
  await page.reload();
  await openActiveAssignment(page);
  const chooser = page.getByRole('region', { name: 'Choisir le mode de correction' });
  await chooser.getByRole('button', { name: /Corriger plusieurs copies/ }).click();
  const series = page.getByRole('region', { name: 'Copies du devoir' });
  await series.getByLabel('Démarrer automatiquement la correction').uncheck();
  const imageBase64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 8;
    canvas.height = 4;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D unavailable');
    context.fillStyle = '#174f78';
    context.fillRect(0, 0, 4, 4);
    context.fillStyle = '#e4a23a';
    context.fillRect(4, 0, 4, 4);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await series.locator('#series-copy-files').setInputFiles({
    name: 'schema-cellule.png',
    mimeType: 'image/png',
    buffer: Buffer.from(imageBase64, 'base64'),
  });

  await series.getByRole('button', { name: 'Voir la copie' }).click();

  const previewPanel = series.getByRole('region', { name: 'Aperçu de schema-cellule.png' });
  const preview = previewPanel.getByRole('img', { name: 'Page 1 de schema-cellule.png' });
  await expect(preview).toBeVisible();
  await expect.poll(() => preview.evaluate((image: HTMLImageElement) => [image.naturalWidth, image.naturalHeight])).toEqual([8, 4]);
  await previewPanel.getByRole('button', { name: 'Tourner la page 1 de schema-cellule.png à droite de 90 degrés' }).click();

  await expect(series.getByText(/Page 1 · tournée de 90°/)).toBeVisible();
  await expect.poll(() => preview.evaluate((image: HTMLImageElement) => [image.naturalWidth, image.naturalHeight])).toEqual([4, 8]);
});

test('teacher can open all 20 pages of a 23 MiB PDF in individual correction', async ({ page }, testInfo) => {
  const pdf = new jsPDF();
  for (let index = 1; index <= 20; index++) {
    if (index > 1) pdf.addPage();
    pdf.text(`Synthetic copy page ${index}`, 15, 20);
  }
  const bytes = Buffer.from(pdf.output('arraybuffer'));
  const startXref = bytes.lastIndexOf('startxref');
  expect(startXref).toBeGreaterThan(0);
  // Add valid PDF comments after the xref table, without moving any referenced object.
  const comment = '% synthetic padding '.padEnd(1023, ' ') + '\n';
  const file = testInfo.outputPath('copie-volumineuse.pdf');
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, Buffer.concat([
    bytes.subarray(0, startXref), Buffer.from(comment.repeat(23 * 1024)), bytes.subarray(startXref),
  ]));

  await page.goto('/');
  await openActiveAssignment(page);
  await page.locator('#copy-files').setInputFiles(file);
  await expect(page.getByRole('button', { name: /Agrandir la page \d+/ })).toHaveCount(20, { timeout: 25_000 });
  await expect(page.getByRole('button', { name: 'Agrandir la page 20' })).toContainText('copie-volumineuse.pdf · page 20');
});
