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
  await panel.getByRole('switch', { name: 'Mode expert' }).check();
  await panel.getByText('Profil de correction', { exact: true }).click();
  const biology = panel.getByRole('region', { name: 'Biologie classique' });
  await expect(biology.getByText('Profil actif · Méthode non disponible')).toBeVisible();
  await panel.getByLabel('Modèle principal').fill('autre');
  await biology.getByLabel('Version publiée par le Laboratoire').selectOption('experience-2');
  await expect(biology.getByRole('button', { name: 'Activer cette méthode' })).toBeDisabled();
  await expect(biology.getByText(/requiert le modèle « validation »/)).toBeVisible();
  await panel.getByLabel('Modèle principal').fill('validation');
  await biology.getByRole('button', { name: 'Activer cette méthode' }).click();
  await expect(biology.getByText('Profil actif · Laboratoire')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Réglages IA' }).click();
  await panel.getByRole('switch', { name: 'Mode expert' }).check();
  await panel.getByText('Profil de correction', { exact: true }).click();
  await expect(biology.getByText('Profil actif · Laboratoire')).toBeVisible();
  await biology.getByRole('button', { name: 'Revenir au Standard' }).click();
  await expect(biology.getByText('Profil actif · Standard')).toBeVisible();
});
