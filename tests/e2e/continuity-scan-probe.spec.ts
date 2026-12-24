import { expect, test } from '@playwright/test';
import { openCustomTests } from './helpers/evaluation-models.ts';

// Browser-level test of the native HTML input, not of Apple's OS-level menu.
test('the laboratory accepts a simulated scan without keeping a file or exposing the probe in teacher mode', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  await openCustomTests(page);
  const probe = page.locator('details').filter({ has: page.getByText('Test de numérisation depuis l’iPhone', { exact: true }) });
  await probe.locator('summary').click();
  const input = probe.getByLabel('Sélection native (PDF ou image)');
  await expect(input).toBeVisible();
  const file = { name: 'scan-test.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7') };
  await input.setInputFiles(file);
  await expect(probe.getByRole('status')).toContainText('scan-test.pdf · application/pdf · 8 octets');
  await expect(input).toHaveValue('');
  await input.setInputFiles(file);
  await expect(probe.getByRole('status')).toContainText('Fichier reçu par le navigateur');
  await probe.getByRole('button', { name: 'Effacer le résultat du test' }).click();
  await expect(probe.getByRole('status')).toContainText('En attente');
  await page.getByRole('button', { name: 'Paramètres généraux' }).click();
  const settings = page.getByRole('dialog', { name: 'Paramètres généraux' });
  await settings.getByRole('switch', { name: 'Mode Laboratoire' }).uncheck();
  await settings.getByRole('button', { name: 'Fermer la fenêtre' }).click();
  await expect(probe).toHaveCount(0);
});
