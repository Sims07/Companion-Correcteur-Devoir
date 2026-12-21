import { test, expect } from '@playwright/test';

test('chooses a reference campaign, versions its settings and preserves incomplete and incompatible archives', async ({page}) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('radar-seeded')) return;
    sessionStorage.setItem('radar-seeded','true');
    const rows = [1,2,3,4].flatMap(n => ['A','B','C'].map(caseId => {
      const model = 'test-biology';
      return {id: n+caseId, caseId, campaignId: 'ref-'+n, profileId: 'bench', profile: 'Essai', model, protocol: 'standard',
        method: n === 4 ? 'visual-decision' : 'generative', provider: 'openai-compatible', recordedAt: '2026-11-0'+n+'T12:00:00Z',
        status: 'success', score: 10, referenceScore: 10,
        decisions: Array.from({length:10},(_,i) => ({id:'p'+i,expected:1,awarded:1})),
        ...(n !== 1 && {radarProfile: {version:1, validatedWorkload:'standard',validatedTransport:'openai',
          roles:{generation:{connectionId:'primary',model}},strategy:'generative',concurrency:1,scheduling:'continuous',
          granularity:'criterion',parameters:{criterionByCriterion:true,temperature:n/10},required:[],fallback:'none'}}) };
    }));
    localStorage.setItem('companion:biology-teacher-radar:v1',JSON.stringify(rows));
  });
  await page.goto('/#/evaluation/dashboard');
  const panel = page.getByRole('region',{name:'Promotion vers Correction'});
  const method = panel.getByRole('article').filter({has:page.getByRole('heading',{name:/Barème standard · generative/})});
  const references = method.getByLabel('Campagne de référence');
  const promote = method.getByRole('button',{name:'Promouvoir vers Correction'});
  await references.selectOption({index:2});
  await expect(method.getByText(/Réglages de campagne non vérifiables/)).toBeVisible();
  await expect(promote).toBeDisabled();
  await references.selectOption({index:1});
  await promote.click();
  await page.getByRole('dialog').getByRole('button',{name:'Confirmer la promotion'}).click();
  await expect(panel.getByRole('status')).toHaveText('Méthode promue vers Correction.');
  await expect(method.getByText('Biologie classique · Promue')).toBeVisible();
  await references.selectOption({index:0});
  await expect(method.getByText(/Nouvelle configuration disponible/)).toBeVisible();
  await promote.click();
  await page.getByRole('dialog').getByRole('button',{name:'Confirmer la promotion'}).click();
  await expect(panel.getByRole('status')).toHaveText('Méthode promue vers Correction.');
  await expect(method.getByText('Biologie classique · Promue')).toBeVisible();
  await page.reload();
  await expect(method.getByText('Biologie classique · Promue')).toBeVisible();
  await expect(panel.getByText(/Incompatible avec Correction/)).toBeVisible();
  await panel.getByText('Historique des promotions').click();
  const firstVersion = panel.getByRole('article').filter({ hasText: /test-biology · Barème standard · generative · openai-compatible · v1/ });
  const secondVersion = panel.getByRole('article').filter({ hasText: /test-biology · Barème standard · generative · openai-compatible · v2/ });
  await expect(firstVersion).toContainText('Remplacée dans le Radar');
  await expect(secondVersion).toContainText('Disponible dans Correction');
  await firstVersion.getByRole('button',{name:'Restaurer cette version'}).click();
  await expect(panel.getByRole('status')).toHaveText('Version restaurée.');
  await expect(firstVersion).toContainText('Disponible dans Correction');
  await expect(secondVersion).toContainText('Remplacée dans le Radar');
  await references.selectOption({index:1});
  await expect(method.getByText('Biologie classique · Promue')).toBeVisible();
  await expect(references.locator('option')).toHaveCount(3);
});
