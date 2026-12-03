import { expect, test } from '@playwright/test';
import { openActiveAssignment } from './helpers/teacher-workspace';
import { PUBLISHED_EXECUTION_PROFILE_PREFIX } from '../../src/evaluation/adapters/storage/publishedExecutionProfileStorage.ts';

test('a published profile requires explicit adoption and can be rolled back', async ({ page }) => {
  await page.addInitScript(prefix => {
    localStorage.setItem(prefix + 'experience-2', JSON.stringify({
      profile: { version: 1, roles: { generation: { connectionId: 'lab', model: 'validation' } },
        strategy: 'generative', scheduling: 'continuous', concurrency: 2, granularity: 'auto', required: [], fallback: 'none' },
      campaignIds: ['validation'],
    }));
  }, PUBLISHED_EXECUTION_PROFILE_PREFIX);
  await page.goto('/');
  await openActiveAssignment(page);
  await page.getByRole('button', { name: 'Configurer l’IA' }).click();
  const panel = page.locator('#teacher-ai-settings-panel');
  await panel.getByText('Profil de correction', { exact: true }).click();
  await expect(panel.getByText('Profil actif · Standard')).toBeVisible();
  await panel.getByLabel('Modèle principal').fill('autre');
  await panel.getByLabel('Version publiée par le Laboratoire').selectOption('experience-2');
  await panel.getByRole('button', { name: 'Adopter cette version' }).click();
  await expect(panel.getByText(/requiert le modèle « validation »/)).toBeVisible();
  await panel.getByLabel('Modèle principal').fill('validation');
  await panel.getByRole('button', { name: 'Adopter cette version' }).click();
  await expect(panel.getByText('Profil actif · experience-2')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Réglages IA' }).click();
  await panel.getByText('Profil de correction', { exact: true }).click();
  await expect(panel.getByText('Profil actif · experience-2')).toBeVisible();
  await panel.getByRole('button', { name: 'Revenir au profil précédent' }).click();
  await expect(panel.getByText('Profil actif · Standard')).toBeVisible();
});
