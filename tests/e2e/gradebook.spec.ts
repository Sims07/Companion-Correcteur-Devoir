import { expect, test } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });
test('carnet V5 · création contextualisée, notes, statistiques et reprise locale', async ({ page }) => {
  await page.goto('/');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const home = page.getByRole('navigation', { name: 'Navigation principale' }).getByText('Mon carnet de notes');
  await button('L2').click();
  await page.getByRole('button', { name: /^TP / }).click();
  await page.getByRole('button', { name: /Nouvelle correction/ }).click();
  await expect(page.getByRole('dialog').getByLabel('Type d’évaluation')).toHaveValue('TP');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Niveau')).toHaveValue('L2');
  await dialog.getByLabel('Classe ou groupe').fill('Groupe B');
  await dialog.getByLabel('Date de l’évaluation').fill('2025-11-07');
  await dialog.getByLabel('Intitulé du devoir').fill('TP de microscopie');
  await button('Créer la correction').click();
  await page.getByLabel('Intitulé de la question 1').fill('Observation');
  await home.click();
  const row = page.getByRole('row', { name: /TP de microscopie/ });
  const actions = row.getByRole('group', { name: 'Actions pour TP de microscopie' });
  await expect(actions.getByRole('button')).toHaveCount(5);
  for (const label of ['Saisir les notes', 'Statistiques', 'Barème', 'Dupliquer sans les copies', 'Supprimer']) {
    const action = actions.getByRole('button', { name: label, exact: true });
    await expect(action).toHaveAttribute('title', label);
    await expect(action.locator('svg')).toBeVisible();
  }
  await actions.getByRole('button', { name: 'Barème' }).press('Enter');
  await expect(page.getByLabel('Intitulé de la question 1')).toHaveValue('Observation');
  await home.click();
  await button('Saisir les notes').click();
  await expect(page.locator('.voice-shortcut')).toContainText('Espace');
  const name = page.getByLabel('Nom de la copie');
  await name.fill('Mia');
  await name.press('Enter');
  await page.getByLabel(/1\. Observation/).fill('0');
  await page.getByLabel(/1\. Observation/).press('Enter');
  await button('Statistiques').click();
  await expect(page.locator('.voice-results-kpis')).toContainText('1 / 1');
  await expect(page.getByRole('heading', { name: 'Résultats par question' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Résultats par question' }).getByRole('row', { name: /Observation/ })).toContainText('0 / 1');
  await expect(page.getByRole('region', { name: 'Résultats par question' }).getByRole('row', { name: /Observation/ })).toContainText('0 %');
  await button('Saisie des notes').click();
  await expect(page.getByRole('heading', { name: 'Points · Mia' })).toBeVisible();
  await page.getByLabel('Nom de la copie').fill('Lina');
  await page.getByLabel('Nom de la copie').press('Enter');
  await page.getByLabel(/1\. Observation/).fill('0.5');
  await page.getByLabel(/1\. Observation/).press('Enter');
  await home.click();
  await page.reload();
  await expect(button('L2')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('Classe ou groupe')).toHaveValue('Groupe B');
  await expect(button('2025 – 2026')).toHaveAttribute('aria-pressed', 'true');
  await button('Tableau des notes').click();
  await expect(page.getByRole('row', { name: /Mia/ })).toContainText('0,00 / 1');
  await expect(page.getByRole('row', { name: /Lina/ })).toContainText('0,50 / 1');
  await expect(page.getByRole('row', { name: /Moyenne/ })).toContainText('0,25 / 1');
  await button('Statistiques').click();
  await expect(page.locator('.voice-results-kpis')).toContainText('2 / 2');
  await home.click();
  await expect(button('Tableau des notes')).toHaveAttribute('aria-pressed', 'true');
  await button('L3').click();
  await expect(page.getByText('TP de microscopie')).toHaveCount(0);
});

test('carnet V5 · la liste avancée et le carnet restent accessibles avec le Laboratoire', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('companion:workspace-visibility:v1',
    JSON.stringify({ laboratory: true, radar: true, observability: true })));
  await page.goto('/');
  await page.getByRole('button', { name: 'Mon carnet de notes' }).click();
  await expect(page.getByRole('button', { name: 'Tableau des notes' })).toBeVisible();
  await page.getByRole('button', { name: 'Retour à la liste avancée' }).click();
  await expect(page.getByRole('heading', { name: 'Mes devoirs' })).toBeVisible();
});
