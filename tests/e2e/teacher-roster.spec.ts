import { test, expect } from '@playwright/test';

test('a teacher prepares numbered questions and pastes a class without opening an automatic correction', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('companion:workspace-visibility:v1', JSON.stringify({ laboratory: false })));
  await page.goto('/');
  await expect(page.getByRole('table', { name: 'Liste des devoirs' })).toBeVisible();
  await expect(page.locator('.memory-fab')).toBeHidden();
  await page.getByRole('button', { name: /Créer un devoir/ }).click();
  await page.getByLabel('Nom du devoir').fill('Observation');
  await page.getByRole('button', { name: /Préparer le barème/ }).first().click();
  await page.getByRole('button', { name: /Ajouter une question/ }).click();
  await page.getByLabel('Numéro de la question 1').fill('2.1');
  await page.getByLabel('Intitulé de la question 1').fill('Légende');
  await page.getByRole('button', { name: 'Ajouter des élèves' }).click();
  await page.getByLabel('Un élève par ligne').fill('Alix\nCamille');
  await page.getByRole('button', { name: 'Enregistrer la liste' }).click();
  await expect(page.getByText('2 élèves', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Saisir les notes' }).click();
  await expect(page.getByLabel('2.1. Légende')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Camille' })).toBeVisible();
  await page.getByRole('button', { name: 'Mes devoirs', exact: true }).last().click();
  await expect(page.getByRole('row', { name: /Observation/ })).toContainText('0/2');
});
