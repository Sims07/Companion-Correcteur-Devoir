import { expect, test } from '@playwright/test';
import { openActiveAssignment } from './helpers/teacher-workspace';

test('the two grading strategies coexist and the selected one persists across navigation', async ({ page }) => {
  await page.goto('/');
  await openActiveAssignment(page);
  await page.getByRole('button', { name: 'Configurer l’IA' }).click();
  const generative = page.getByRole('radio', { name: 'Générative', exact: true });
  const decision = page.getByRole('radio', { name: 'Décisionnelle sur texte' });
  await expect(generative).toBeChecked();
  await decision.check();
  await expect(decision).toBeChecked();
  await page.getByRole('button', { name: 'Terminé, revenir au devoir' }).click();
  await page.reload();
  await openActiveAssignment(page);
  await page.getByRole('button', { name: 'Configurer l’IA' }).click();
  await expect(decision).toBeChecked();
  await generative.check();
  await expect(generative).toBeChecked();
});
