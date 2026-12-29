import { expect, test, type Page } from '@playwright/test';
import { openCustomTests } from './helpers/evaluation-models.ts';

const lightPalette = {
  canvas: 'rgb(251, 248, 242)',
  surface: 'rgb(255, 253, 249)',
  text: 'rgb(43, 43, 49)',
  muted: 'rgb(110, 102, 95)',
  border: 'rgb(233, 225, 213)',
  strongBorder: 'rgb(207, 189, 172)',
  active: 'rgb(161, 77, 55)',
  switchOn: 'rgb(22, 128, 61)',
  switchOff: 'rgb(107, 114, 128)',
};

const lightOnly = /^(only light|light only)$/;

async function expectLightShell(page: Page) {
  await page.mouse.move(0, 0);
  const navigation = page.getByRole('navigation', { name: 'Navigation principale' });
  await expect(page.locator('html')).toHaveCSS('color-scheme', lightOnly);
  await expect(page.locator('html')).toHaveCSS('background-color', lightPalette.canvas);
  await expect(page.locator('body')).toHaveCSS('background-color', lightPalette.canvas);
  await expect(page.locator('body')).toHaveCSS('color', lightPalette.text);
  const header = page.locator('.topbar');
  await expect(header).toHaveCSS('background-color', lightPalette.surface);
  const position = await header.evaluate(element => {
    const { x, y, width } = element.getBoundingClientRect();
    return { x, y: y + window.scrollY, width, viewport: document.documentElement.clientWidth };
  });
  expect(position).toEqual({ x: 0, y: 0, width: position.viewport, viewport: position.viewport });
  await expect(navigation).toHaveCSS('background-color', lightPalette.surface);
  await expect(navigation).toHaveCSS('border-top-color', lightPalette.border);
  await expect(navigation.locator('button[aria-current="page"]')).toHaveCSS('background-color', lightPalette.active);
  await expect(navigation.getByRole('button', { name: 'Paramètres généraux' })).toHaveCSS('color', lightPalette.muted);
}

const viewports = [
  { name: 'ordinateur', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
];

for (const viewport of viewports) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(`${viewport.name} · préférence ${colorScheme}`, () => {
      test.use({ viewport, colorScheme, storageState: { cookies: [], origins: [] } });

      test('le thème clair reste identique dans les espaces Professeur et Laboratoire', async ({ page }, testInfo) => {
        // Desktop WebKit can spend most of the default test budget rendering the full-page evidence on CI.
        if (viewport.name === 'ordinateur' && testInfo.project.name === 'webkit') test.setTimeout(60_000);
        await page.goto('/');
        expect(await page.evaluate(scheme => matchMedia(`(prefers-color-scheme: ${scheme})`).matches, colorScheme)).toBe(true);
        const navigation = page.getByRole('navigation', { name: 'Navigation principale' });

        async function capture(screen: string) {
          if (screen === 'mes-devoirs' || screen === 'correction') {
            await expect(page.locator('html')).toHaveCSS('color-scheme', lightOnly);
            await expect(page.locator('body')).toHaveCSS('background-color', lightPalette.canvas);
            await expect(page.locator('.topbar')).toHaveCount(0);
            await expect(page.getByRole('group', { name: 'Outils du carnet' }).getByRole('button',
              { name: 'Paramètres généraux' })).toBeVisible();
          } else {
            await expectLightShell(page);
          }
          await page.screenshot({ path: testInfo.outputPath(`${screen}-${viewport.name}-${colorScheme}.png`), fullPage: true, animations: 'disabled' });
        }

        await expect(page.getByRole('heading', { name: 'Mon carnet de notes' })).toBeVisible();
        await expect(navigation.getByRole('button', { name: 'Laboratoire' })).toHaveCount(0);
        const assignment = page.locator('.gb-list tbody tr');
        await expect(assignment).toHaveCSS('background-color', lightPalette.surface);
        await capture('mes-devoirs');

        await assignment.getByRole('rowheader').getByRole('button', { name: 'Devoir de biologie', exact: true }).click();
        await expect(page.getByRole('button', { name: 'Corriger avec l’IA' })).toBeVisible();
        await expect(page.locator('.gb-open .voice-notebook')).toHaveCSS('background-color', lightPalette.surface);
        await page.getByRole('button', { name: 'Corriger avec l’IA' }).click();
        await expect(page.getByRole('heading', { name: 'Suivi des copies' })).toBeVisible();
        const correction = page.locator('.gb-open .voice-notebook');
        await expect(correction).toHaveCSS('background-color', lightPalette.surface);
        await expect(correction.getByRole('navigation', { name: 'Rubriques du devoir' })).toBeVisible();
        await capture('correction');

        await correction.getByRole('button', { name: 'Réglages IA', exact: true }).click();
        const settings = page.getByRole('region', { name: 'Réglages de l’intelligence artificielle' });
        const connection = settings.getByRole('group', { name: 'Connexion IA' });
        await expect(connection).toHaveCSS('background-color', lightPalette.surface);
        await expect(connection).toHaveCSS('border-top-color', lightPalette.border);
        for (const control of [connection.getByLabel('Adresse du serveur'), connection.getByLabel('Fournisseur IA')]) {
          await expect(control).toHaveCSS('color-scheme', lightOnly);
          await expect(control).toHaveCSS('background-color', lightPalette.surface);
          await expect(control).toHaveCSS('color', lightPalette.text);
          await expect(control).toHaveCSS('border-top-color', lightPalette.strongBorder);
        }
        const diagram = settings.getByRole('switch', { name: 'Mode expert' });
        await expect(diagram).toHaveCSS('background-color', lightPalette.switchOff);
        await expect(diagram).toHaveCSS('box-shadow', 'none');
        await diagram.check();
        await expect(diagram).toHaveCSS('width', '44px');
        await expect(diagram).toHaveCSS('background-color', lightPalette.switchOn);
        await expect(diagram).not.toHaveCSS('box-shadow', 'none');
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
        await capture('reglages-ia');

        await navigation.getByRole('button', { name: 'Paramètres généraux' }).click();
        const dialog = page.getByRole('dialog', { name: 'Paramètres généraux' });
        await expect(dialog).toHaveCSS('background-color', lightPalette.surface);
        await expect(dialog).toHaveCSS('color', lightPalette.text);
        await expect(dialog).toHaveCSS('color-scheme', lightOnly);
        await dialog.getByRole('switch', { name: 'Mode Laboratoire' }).check();
        const networkCapture = dialog.getByRole('switch', { name: 'Enregistrer les requêtes réseau' });
        await expect(networkCapture).not.toBeChecked();
        await networkCapture.check();
        await capture('parametres-generaux');
        await dialog.getByRole('button', { name: 'Fermer' }).click();

        await navigation.getByRole('button', { name: 'Laboratoire' }).click();
        await openCustomTests(page);
        await expect(page.getByRole('heading', { name: 'Laboratoire', exact: true })).toBeVisible();
        await expect(page.locator('.evaluation-config-workspace')).toBeVisible();
        await capture('laboratoire');

        await navigation.getByRole('button', { name: 'Suivi & diagnostic' }).click();
        const diagnostics = page.getByRole('region', { name: 'Inspecteur réseau' });
        await expect(diagnostics.getByRole('region', { name: 'Liste des requêtes' })).toHaveCSS('background-color', lightPalette.surface);
        const diagnosticCheckbox = diagnostics.getByRole('checkbox', { name: 'Inclure les messages d’erreur serveur non reconnus' });
        await expect(diagnosticCheckbox).toHaveCSS('color-scheme', lightOnly);
        await diagnosticCheckbox.check();
        await expect(diagnosticCheckbox).toBeChecked();
        await capture('diagnostic');

        await page.getByRole('navigation', { name: 'Détails du suivi' }).getByRole('button', { name: 'Suivi des corrections' }).click();
        await expect(page.getByRole('heading', { name: 'Observabilité' })).toBeVisible();
        await expect(page.locator('.observability-panel').first()).toHaveCSS('background-color', lightPalette.surface);
        await capture('suivi');

        await navigation.getByRole('button', { name: 'Réglages IA' }).click();
        await expect(diagram).toBeChecked();
        await expectLightShell(page);
        await navigation.getByRole('button', { name: 'Mes devoirs' }).click();
        await expect(page.locator('.assignment-overview-card')).toBeVisible();
        await expectLightShell(page);
      });
    });
  }
}

// A white horizontal border is not a usable modal, even if the dialog has an open attribute.
test('general settings fit a short desktop window and the backup controls remain accessible', async ({ page }) => {
  await page.setViewportSize({ width: 1152, height: 560 });
  await page.goto('/');
  const trigger = page.getByRole('button', { name: 'Paramètres généraux' });
  // Safari need not focus buttons on a mouse click; explicitly start with keyboard focus.
  await trigger.focus();
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Paramètres généraux' });
  await expect(dialog.getByRole('heading', { name: 'Paramètres généraux' })).toBeInViewport();
  const box = await dialog.boundingBox();
  expect(box!.height).toBeGreaterThan(200);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(560);
  const backup = dialog.getByRole('button', { name: 'Télécharger ma sauvegarde' });
  await backup.scrollIntoViewIfNeeded();
  await expect(backup).toBeInViewport();
  await expect(backup).toBeEnabled();
  await expect(dialog.getByRole('button', { name: 'Fermer la fenêtre' })).toBeInViewport();
  await dialog.getByRole('button', { name: 'Fermer la fenêtre' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});
