import { expect, test } from '@playwright/test';
import { openCustomTests } from './helpers/evaluation-models.ts';

const endpoint = 'http://localhost:1234';
const settingsTitle = 'Réglages de l’intelligence artificielle';

test('global settings survive navigation, reload and disabled specialist switches', async ({ page }) => {
  await page.route(endpoint + '/api/v1/models', route => route.fulfill({ json: { models: [{ type: 'llm', key: 'vision-locale' }] } }));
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

  await settings.getByRole('switch', { name: 'Mode expert' }).check();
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

test('expert visibility never switches the selected correction method', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Navigation principale' });
  await nav.getByRole('button', { name: 'Réglages IA' }).click();
  const settings = page.getByRole('region', { name: settingsTitle });
  const visibility = settings.getByRole('switch', { name: 'Mode expert' });
  await expect(visibility).not.toBeChecked();
  const editor = settings.getByRole('group', { name: 'Réglages personnels · Schémas scientifiques' });
  await expect(editor).toHaveCount(0);
  await settings.getByLabel('Modèle principal').fill('vision-locale');
  const summary = settings.getByRole('region', { name: 'Méthodes utilisées' });
  await expect(summary).toContainText('Standard · Générative · vision-locale');
  await visibility.check();
  await editor.getByLabel('Parallélisme').selectOption('8');
  await editor.getByLabel('Activer le raisonnement (Thinking)').check();
  await editor.getByLabel('Niveau de raisonnement').selectOption('low');
  await expect(summary).not.toContainText('Réglages personnels');
  await editor.getByLabel('Utiliser mes réglages pour cette catégorie').check();
  await expect(summary).toContainText('Réglages personnels · Générative · vision-locale');
  await visibility.uncheck();
  await expect(editor).toHaveCount(0);
  await expect(summary).toContainText('Réglages personnels · Générative · vision-locale');
  const saved = await page.evaluate(() => localStorage.getItem('companion:correction-ai:v1'));
  await page.reload();
  await expect(visibility).not.toBeChecked();
  await expect(summary).toContainText('Réglages personnels · Générative · vision-locale');
  await visibility.check();
  await expect(editor.getByLabel('Parallélisme')).toHaveValue('8');
  await expect(editor.getByLabel('Niveau de raisonnement')).toHaveValue('low');
  expect(await page.evaluate(() => localStorage.getItem('companion:correction-ai:v1'))).toBe(saved);
  await editor.getByLabel('Utiliser mes réglages pour cette catégorie').uncheck();
  await expect(summary).not.toContainText('Réglages personnels');
  await expect(editor.getByLabel('Parallélisme')).toHaveValue('8');
});

test('offers up to eight biology criteria and a local Responses parent without altering the diagram settings', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: 'Réglages IA' }).click();
  const settings = page.getByRole('region', { name: settingsTitle });
  await settings.getByRole('switch', { name: 'Mode expert' }).check();
  const biology = settings.getByRole('group', { name: 'Réglages personnels · Biologie classique' });
  const diagram = settings.getByRole('group', { name: 'Réglages personnels · Schémas scientifiques' });
  const workers = biology.getByLabel('Critères analysés en parallèle');
  const shared = biology.getByRole('switch', { name: 'Contexte mère partagé (LM Studio Responses local)' });
  await expect(shared).toBeDisabled();
  await workers.selectOption('8');
  await settings.getByRole('group', { name: 'Connexion IA', exact: true }).getByLabel('Fournisseur IA').selectOption('lmstudio');
  await settings.locator('#ai-endpoint').fill('https://macmini.local/v1/responses');
  await settings.getByLabel('Modèle principal').fill('analyse-locale');
  await shared.check();
  await biology.getByLabel('Utiliser mes réglages pour cette catégorie').check();
  await expect(diagram.getByLabel('Parallélisme')).toHaveValue('1');
  await page.reload();
  await expect(workers).toHaveValue('8');
  await expect(shared).toBeChecked();
  await expect(biology.getByLabel('Utiliser mes réglages pour cette catégorie')).toBeChecked();
  await expect(settings.getByRole('region', { name: 'Méthodes utilisées' })).toContainText('Réglages personnels · Générative · analyse-locale');
});

test('retired settings cannot contact the former server or forward credentials to LM Studio', async ({ page }) => {
  const retiredRequests: string[] = [];
  const headers: Array<string | undefined> = [];
  await page.route('http://localhost:11434/**', route => {
    retiredRequests.push(route.request().url());
    return route.abort();
  });
  await page.route(endpoint + '/api/v1/models', route => {
    headers.push(route.request().headers().authorization);
    return route.fulfill({ json: { models: [{ type: 'llm', key: 'local' }] } });
  });
  await page.addInitScript(() => {
    const address = 'http://localhost:11434';
    localStorage.setItem('companion:correction-ai:v1', JSON.stringify({
      primary: { provider: 'ollama', address, model: 'old', token: 'private' },
    }));
    localStorage.setItem('companion-correcteur:ollama-configuration:v1', JSON.stringify({
      apiCompatible: false, endpoint: address, apiKey: 'private', analysisModel: 'old',
    }));
  });
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: 'Réglages IA' }).click();
  const settings = page.getByRole('region', { name: settingsTitle });
  await expect(settings.locator('option[value="ollama"]')).toHaveCount(0);
  await settings.getByRole('button', { name: 'Tester la connexion' }).click();
  await expect(settings.getByRole('status')).toContainText('1 modèle');
  expect(headers.length).toBeGreaterThan(0);
  expect(headers.every(value => !value)).toBe(true);
  expect(retiredRequests).toEqual([]);
});
