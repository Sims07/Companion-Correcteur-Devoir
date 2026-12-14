import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const appPackage = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string };

test('shows the app version in the header and offers reload for another published build', async ({ page }) => {
  await page.route('**/version.json', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ version: '99.0.0', revision: 'f'.repeat(40) }),
    });
  });
  await page.goto('/');
  const version = page.getByRole('button', { name: /Version de l’application/ });
  await expect(version).toBeVisible();
  await expect(version).toContainText('v' + appPackage.version);
  await expect(version).not.toContainText('local');
  await expect(version).toContainText('Mise à jour');
  await version.click();
  await expect(page.getByRole('status').getByText('Une nouvelle version est disponible.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Nouveautés de cette version' })).toBeVisible();
  await expect(page.getByText('Les nouveautés seront disponibles pour une version publiée.')).toBeVisible();
  await expect(page.getByText('Identifiant du build :')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Recharger la dernière version' })).toBeVisible();
  // Local/PR builds do not point to a release that has not been published.
  await expect(page.getByRole('link', { name: 'Voir la release GitHub' })).toHaveCount(0);
  await page.getByText('Détails techniques').click();
  await expect(page.getByRole('link', { name: 'Voir le commit sur GitHub' })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(version).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('does not claim the installed version is current if the published version is unreachable', async ({ page }) => {
  await page.route('**/version.json', (route) => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: /Version de l’application/ }).click();
  await expect(page.getByRole('status').getByText(/Vérification des mises à jour indisponible/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Recharger la dernière version' })).toHaveCount(0);
});

test('dismisses the version panel outside or with Escape without closing on internal clicks', async ({ page }) => {
  await page.route('**/version.json', (route) => route.abort());
  await page.goto('/');
  const version = page.getByRole('button', { name: /Version de l’application/ });
  const panel = page.getByRole('region', { name: 'Détails de la version' });
  await version.click();
  await expect(panel).toBeVisible();
  await panel.getByText('Détails techniques').click();
  await expect(panel).toBeVisible();
  await page.getByRole('button', { name: /Notifications/ }).click();
  await expect(panel).toBeHidden();
  await expect(page.getByRole('region', { name: 'Historique des notifications' })).toBeVisible();
  await version.click();
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(version).toBeFocused();
  await version.click();
  await version.click();
  await expect(panel).toBeHidden();
});

test.describe('teacher notebook without the Laboratory', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test('keeps the bell at hand and moves update controls into About', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('**/version.json', route => route.fulfill({ json: { version: '99.0.0', revision: 'f'.repeat(40) } }));
    await page.goto('/');
    await expect(page.locator('.topbar')).toHaveCount(0);
    const actions = page.getByRole('group', { name: 'Outils du carnet' });
    await actions.getByRole('button', { name: /^Notifications/ }).click();
    await expect(page.getByRole('region', { name: 'Historique des notifications' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: /Version de l’application/ })).toHaveCount(0);
    await actions.getByRole('button', { name: 'Paramètres généraux' }).click();
    const settings = page.getByRole('dialog', { name: 'Paramètres généraux' });
    await expect(settings.getByRole('heading', { name: 'À propos' })).toBeVisible();
    await settings.getByRole('button', { name: /Version de l’application/ }).click();
    await expect(settings.getByRole('button', { name: 'Recharger la dernière version' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(settings).toBeVisible();
    await settings.getByRole('button', { name: 'Réglages IA' }).click();
    await expect(page).toHaveURL(/#\/reglages-ia$/);
    await page.getByRole('button', { name: 'Terminé', exact: true }).click();
    await expect(actions).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
