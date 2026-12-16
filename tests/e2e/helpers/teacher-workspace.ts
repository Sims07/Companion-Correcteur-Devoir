import { expect, type Page } from '@playwright/test';

/** Open the selected assignment and enter the copy-import step used by correction-flow tests. */
export async function openActiveAssignment(page: Page, gradebookTitle?: string): Promise<void> {
  // A refresh now restores the previously visited route. Tests that explicitly
  // restart the teacher flow must return to the assignment library themselves.
  if (gradebookTitle) {
    const book = page.getByRole('region', { name: 'Carnet de notes' });
    if (!await book.isVisible()) {
      await page.getByRole('button', { name: 'Mon carnet de notes', exact: true }).click();
    }
    await page.getByRole('table', { name: 'Corrections' }).getByRole('rowheader').getByRole('button', { name: gradebookTitle, exact: true }).click();
    // The title opens the notebook. This fixture exercises the advanced single-copy editor.
    await page.getByRole('navigation', { name: 'Rubriques du devoir' }).getByRole('button', { name: 'Barème' }).click();
    await expect(page).toHaveURL(/#\/devoir\/[^/]+\/bareme\?carnet=1$/);
    // Open the legacy single-copy workspace explicitly rather than expecting the
    // carnet's rubric tab to leave its own navigation.
    await page.goto(page.url().replace(/\?carnet=1$/, ''));
  } else {
    await page.getByRole('navigation', { name: 'Navigation principale' })
      .getByRole('button', { name: 'Mes devoirs', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Mes devoirs' })).toBeVisible();
    await page.getByRole('button', { name: /Reprendre le devoir/ }).click();
  }
  await expect(page.locator('.teacher-workspace-navigation')).toBeVisible();
  await expect(page.getByRole('tablist', { name: 'Sections du devoir' })).toBeVisible();
  // The library can reopen the last copy or rubric. Start this fixture from the copies list.
  await expect(page).toHaveURL(/#\/devoir\/[^/]+\//);
  await page.getByRole('tab', { name: 'Copies', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Suivi des copies' })).toBeVisible();
  await page.locator('.copy-overview-heading').getByRole('button', { name: /Ajouter des copies/ }).click();
  await expect(page.getByRole('heading', { name: 'Ajouter des copies' })).toBeVisible();
  await page.getByRole('button', { name: 'Préparer manuellement une copie et ses pages' }).click();
  await expect(page.getByRole('heading', { name: 'Ajouter une copie' })).toBeVisible();
}
