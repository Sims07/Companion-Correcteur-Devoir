import { expect, test } from '@playwright/test';

test('the assignment library is the entry point and opens the selected teacher workspace', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Mes devoirs' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Créer un devoir/ })).toBeVisible();
  await expect(page.locator('.assignment-overview-card')).toHaveCount(1);

  await page.locator('.assignment-overview-card').getByRole('button', { name: /Reprendre le devoir/ }).click();
  await expect(page.locator('.teacher-workspace-navigation')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Mes devoirs' })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Fil d’Ariane' })).toContainText('Devoir de biologie');
  await expect(page.getByRole('heading', { name: 'Suivi des copies' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Filtrer les copies' })).toBeVisible();
  await expect(page.locator('.copy-overview-heading').getByRole('button', { name: /Ajouter des copies/ })).toBeVisible();

  await page.getByRole('button', { name: 'Mes devoirs' }).click();
  await expect(page.getByRole('heading', { name: 'Mes devoirs' })).toBeVisible();
});

test('teachers can create and delete an assignment from the library', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Créer un devoir/ }).click();
  await expect(page.locator('.teacher-workspace-navigation')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Préparer une évaluation' })).toBeVisible();
  await page.getByLabel(/Nom du devoir/).fill('Contrôle de biologie');
  await page.getByRole('button', { name: /Préparer le barème/ }).click();
  await expect(page.locator('.teacher-workspace-navigation')).toBeVisible();
  await expect(page.locator('.assignment-details-collapsible')).toBeVisible();
  await page.getByRole('button', { name: 'Mes devoirs' }).click();

  const card = page.locator('.assignment-overview-card').filter({ hasText: 'Contrôle de biologie' });
  await expect(card).toBeVisible();
  const remove = card.getByRole('button', { name: 'Supprimer', exact: true });
  await expect(remove.locator('svg')).toBeVisible();
  await expect(remove).toHaveCSS('box-shadow', 'none');
  await remove.click();
  const confirmation = page.getByRole('dialog', { name: 'Supprimer ce devoir ?' });
  await expect(confirmation).toBeVisible();
  await expect(confirmation).toContainText('Contrôle de biologie');
  await expect(confirmation).toHaveCSS('background-color', 'rgb(255, 253, 249)');
  await confirmation.getByRole('button', { name: 'Annuler' }).click();
  await expect(page.locator('.assignment-overview-card')).toHaveCount(2);
  await card.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await confirmation.getByRole('button', { name: 'Supprimer le devoir' }).click();
  await expect(page.locator('.assignment-overview-card')).toHaveCount(1);
});

test('the assignment library keeps 20 assignments discoverable across pages and searches every page', async ({ page }) => {
  await page.goto('/');
  test.setTimeout(60_000);
  for (let index = 0; index < 19; index += 1) {
    await page.getByRole('button', { name: /Créer un devoir/ }).click();
    await page.getByLabel(/Nom du devoir/).fill('Nouveau devoir ' + index);
    await page.getByRole('button', { name: /Préparer le barème/ }).click();
    await page.getByRole('button', { name: 'Mes devoirs' }).click();
  }
  const cards = page.locator('.assignment-overview-card');
  const pages = page.getByRole('navigation', { name: 'Pages des devoirs' });
  const next = pages.getByRole('button', { name: 'Suivant' });
  const previous = pages.getByRole('button', { name: 'Précédent' });
  await expect(previous).toBeDisabled();
  const titles = new Set<string>();
  for (let index = 0; index < 4; index += 1) {
    if (index) await next.click();
    await expect(pages).toContainText(`${index * 5 + 1} à ${index * 5 + 5} sur 20 devoirs`);
    await expect(cards).toHaveCount(5);
    for (const title of await cards.locator('h3').allTextContents()) titles.add(title);
  }
  expect(titles.size).toBe(20);
  await expect(next).toBeDisabled();
  await previous.click();
  await expect(pages).toContainText('11 à 15 sur 20 devoirs');
  const search = page.getByRole('searchbox', { name: 'Rechercher un devoir' });
  await search.fill('Nouveau devoir');
  await expect(pages).toContainText('1 à 5 sur 19 devoirs');
  await expect(previous).toBeDisabled();
  await search.fill('Nouveau devoir 18');
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('Nouveau devoir 18');
  await expect(pages).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.assignments-card-grid')).toBeVisible();
  await expect(page.locator('.assignment-overview-card').first()).toBeVisible();
});

test.describe('suppression dans le carnet professeur', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  const profilesKey = 'companion-correcteur:assignments:v1';
  const activeKey = 'companion-correcteur:active-assignment:v1';
  const bookKey = 'companion-correcteur:voice-notebook:v1:assignment-default';

  async function prepareNotebook(page: import('@playwright/test').Page) {
    await page.goto('/');
    await expect(page.locator('.gb-list')).toBeVisible();
    await page.evaluate(({ profilesKey, activeKey }) => {
      const [biology] = JSON.parse(localStorage.getItem(profilesKey)!);
      const current = { ...biology, id: 'assignment-current', title: 'Devoir à conserver' };
      localStorage.setItem(profilesKey, JSON.stringify([biology, current]));
      localStorage.setItem(activeKey, current.id);
    }, { profilesKey, activeKey });
    await page.reload();
    await expect(page.locator('.gb-list')).toContainText('Devoir à conserver');
    return page.locator('.gb-list tbody tr').filter({ hasText: 'Devoir de biologie' });
  }

  test('un devoir non actif reste supprimé après actualisation', async ({ page }) => {
    const biology = await prepareNotebook(page);
    await biology.getByRole('button', { name: 'Supprimer', exact: true }).click();
    await page.getByRole('button', { name: 'Supprimer le devoir', exact: true }).click();
    await expect(biology).toHaveCount(0);
    await page.reload();
    await expect(page.locator('.gb-list')).toContainText('Devoir à conserver');
    await expect(biology).toHaveCount(0);
  });

  test('un échec du stockage conserve le devoir et ses notes', async ({ page }) => {
    const biology = await prepareNotebook(page);
    const originalNotes = '{"fixture":"notes à conserver"}';
    await page.evaluate(({ profilesKey, bookKey, originalNotes }) => {
      localStorage.setItem(bookKey, originalNotes);
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === profilesKey) throw new DOMException('Stockage indisponible', 'QuotaExceededError');
        set.call(this, key, value);
      };
    }, { profilesKey, bookKey, originalNotes });
    await biology.getByRole('button', { name: 'Supprimer', exact: true }).click();
    await page.getByRole('button', { name: 'Supprimer le devoir', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Le devoir n’a pas été supprimé' })).toBeVisible();
    await expect(biology).toBeVisible();
    expect(await page.evaluate(key => localStorage.getItem(key), bookKey)).toBe(originalNotes);
  });
});
