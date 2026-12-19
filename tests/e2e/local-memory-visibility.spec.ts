import { expect, test } from '@playwright/test';

test('teacher correction rules never overlay model evaluation or network diagnostics', async ({ page }) => {
  await page.goto('/');
  const floatingRules = page.locator('.memory-fab');

  // The correction assistant remains accessible in the teacher workspace.
  await expect(floatingRules).toBeVisible();
  await floatingRules.click();
  await expect(page.getByRole('complementary', { name: 'Règles de correction' })).toBeVisible();

  // Keyboard navigation remains possible even while the teacher panel is open.
  await page.getByRole('button', { name: 'Laboratoire' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Laboratoire' })).toBeVisible();
  await expect(floatingRules).toBeHidden();
  await expect(page.locator('.memory-panel')).toBeHidden();

  // Navigating between evaluation and diagnostics must not restore an overlay.
  await page.getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('button', { name: 'Suivi & diagnostic' }).click();
  await expect(floatingRules).toBeHidden();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(floatingRules).toBeHidden();
  expect(await page.evaluate(() =>
    document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: 'Mes devoirs' }).click();
  await expect(floatingRules).toBeVisible();
  await floatingRules.click();
  await expect(page.locator('.memory-panel')).toBeHidden();
});

test('three gradebook reloads and the rules selector never read the full archive', async ({ page }) => {
  await page.addInitScript(() => {
    const reads: string[] = [];
    Object.assign(window, { archiveReads: reads });
    const all = IDBObjectStore.prototype.getAll;
    IDBObjectStore.prototype.getAll = function (...args) {
      if (this.name === 'local-corrections') reads.push(this.name);
      return all.apply(this, args);
    };
  });
  await page.goto('/');
  for (let reload = 0; reload < 3; reload++) {
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Mes devoirs' })).toBeVisible();
    await page.locator('.memory-fab').click();
    await expect(page.locator('#memory-correction-select option').first()).toBeAttached();
    expect(await page.evaluate(() => (window as Window & { archiveReads?: string[] }).archiveReads)).toEqual([]);
  }
});
