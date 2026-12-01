import { expect, test } from '@playwright/test';

test('general settings distinguish active and inactive switches, including keyboard focus', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Paramètres généraux' }).click();
  const dialog = page.getByRole('dialog', { name: 'Paramètres généraux' });
  const radar = dialog.getByRole('switch', { name: 'Afficher le Radar' });
  await expect(radar).toBeChecked();
  const style = () => radar.evaluate(element => {
    const css = getComputedStyle(element);
    return { color: css.backgroundColor, position: css.backgroundPosition, shadow: css.boxShadow, outline: css.outlineStyle };
  });
  const active = await style();
  expect(active.color).toBe('rgb(22, 128, 61)');
  expect(active.shadow).not.toBe('none');
  await radar.focus();
  await page.keyboard.press('Space');
  await expect(radar).not.toBeChecked();
  const inactive = await style();
  expect(inactive.color).toBe('rgb(107, 114, 128)');
  expect(inactive.position).not.toBe(active.position);
  expect(inactive.shadow).toBe('none');
  expect(inactive.outline).toBe('solid');
  await page.keyboard.press('Space');
  await expect(radar).toBeChecked();
  await expect(radar).toHaveCSS('background-color', active.color);
  for (const control of await dialog.getByRole('switch').all()) {
    await expect(control).toHaveCSS('width', '44px');
  }
});
