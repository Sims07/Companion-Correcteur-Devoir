import { expect, test } from '@playwright/test';
import { openCustomTests } from './helpers/evaluation-models.ts';

const endpoint = 'http://localhost:11434';
const settingsTitle = 'Réglages de l’intelligence artificielle';

test('global settings survive navigation, reload and disabled specialist switches', async ({ page }) => {
  await page.route(endpoint + '/api/tags', route => route.fulfill({ json: { models: [{ name: 'vision-locale' }] } }));
  await page.goto('/');
  const navigation = page.getByRole('navigation', { name: 'Navigation principale' });
  await navigation.getByRole('button', { name: 'Réglages IA' }).click();
  const settings = page.getByRole('region', { name: settingsTitle });
  await expect(page).toHaveURL(/#\/reglages-ia$/);
  await expect(settings).toBeVisible();
  await expect(page.getByRole('tablist', { name: 'Sections du devoir' })).toHaveCount(0);
  await settings.getByRole('button', { name: 'Tester la connexion' }).click();
  await expect(settings.getByRole('status')).toContainText('1 modèle');
  await settings.getByLabel('Modèle principal').selectOption('vision-locale');

  const diagram = settings.getByRole('group', { name: 'Modèle pour les schémas scientifiques' });
  const diagramSwitch = diagram.getByRole('switch', { name: 'Modèle pour les schémas scientifiques' });
  await expect(diagram.getByLabel('Modèle spécialisé')).toHaveCount(0);
  await diagramSwitch.focus();
  await page.keyboard.press('Space');
  await expect(diagramSwitch).toBeChecked();
  const separate = diagram.getByRole('switch', { name: 'Utiliser une autre connexion' });
  await separate.check();
  await diagram.getByLabel('Fournisseur IA').selectOption('lmstudio');
  await diagram.getByLabel('Adresse du serveur').fill('https://diagrammes.local/v1/responses');
  await expect(diagram.getByLabel('Jeton d’accès')).toBeHidden();
  await diagram.getByText('Authentification facultative').click();
  await diagram.getByLabel('Jeton d’accès').fill('configuration-locale');
  await diagram.getByLabel('Modèle spécialisé').fill('diagramme-local');
  await separate.uncheck();
  await expect(diagram.getByLabel('Adresse du serveur')).toHaveCount(0);
  await diagramSwitch.uncheck();
  await expect(diagram.getByLabel('Modèle spécialisé')).toHaveCount(0);

  await navigation.getByRole('button', { name: 'Laboratoire' }).click();
  await expect(settings).toHaveCount(0);
  await openCustomTests(page);
  await page.getByRole('button', { name: 'Gérer les configurations' }).click();
  await page.getByRole('button', { name: 'Modifier les réglages courants' }).click();
  const experiment = page.getByRole('dialog', { name: 'Créer ou modifier une configuration IA' });
  await experiment.getByRole('button', { name: 'Reprendre la connexion et les modèles du professeur' }).click();
  const experimentalModel = experiment.getByLabel('Modèle génératif', { exact: true });
  await expect(experimentalModel).toHaveValue('vision-locale');
  await experimentalModel.fill('modele-experimental');
  await experiment.getByRole('button', { name: 'Fermer', exact: true }).click();
  await navigation.getByRole('button', { name: 'Réglages IA' }).click();
  await page.reload();
  await expect(settings.getByLabel('Modèle principal')).toHaveValue('vision-locale');
  await expect(diagramSwitch).not.toBeChecked();
  await diagramSwitch.check();
  await expect(separate).not.toBeChecked();
  await separate.check();
  await expect(diagram.getByLabel('Modèle spécialisé')).toHaveValue('diagramme-local');
  await expect(diagram.getByLabel('Adresse du serveur')).toHaveValue('https://diagrammes.local/v1/responses');
  await diagram.getByText('Authentification facultative').click();
  await expect(diagram.getByLabel('Jeton d’accès')).toHaveValue('configuration-locale');

  await navigation.getByRole('button', { name: 'Mes devoirs', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Mes devoirs' })).toBeVisible();
  await page.goBack();
  await expect(settings).toBeVisible();
});

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`settings stay legible at ${viewport.width}px in ${colorScheme} mode`, async ({ page }, testInfo) => {
      await page.setViewportSize(viewport);
      await page.emulateMedia({ colorScheme });
      await page.goto('/#/reglages-ia');
      const settings = page.getByRole('region', { name: settingsTitle });
      const diagram = settings.getByRole('switch', { name: 'Modèle pour les schémas scientifiques' });
      await diagram.check();
      await expect(diagram).toHaveCSS('width', '44px');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      await page.screenshot({ path: testInfo.outputPath('reglages-ia.png'), fullPage: true, animations: 'disabled' });
    });
  }
}
