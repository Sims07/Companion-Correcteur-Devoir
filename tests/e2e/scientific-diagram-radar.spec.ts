import { expect, test } from '@playwright/test';
import { DIAGRAM_SENSITIVITY_CASES } from '../../src/evaluation/domain/scientificDiagramSensitivity.ts';
import { SCIENTIFIC_DIAGRAM_LABEL_POINTER_TARGET } from '../../src/evaluation/domain/scientificDiagramFixtures.ts';

test('benchmark radar ranks complete scientific candidates and reveals the original evidence after reload', async ({ page }) => {
  const now = '2026-11-10T19:00:00Z';
  const inputs = (['reference', 'arrows', 'semantic', 'graph'] as const).map((protocol, index) => {
    const cases = (protocol === 'reference' ? ['A', 'B', 'C'] : protocol === 'arrows' ? ['D', 'E']
      : DIAGRAM_SENSITIVITY_CASES.map((item) => item.id)).map((caseId) => {
      const gold = protocol === 'reference' ? { 'graphic::quality': 'present', 'understanding::phase': 'present' }
        : protocol === 'arrows' ? { [SCIENTIFIC_DIAGRAM_LABEL_POINTER_TARGET]: caseId === 'D' ? 'present' : 'absent' }
          : DIAGRAM_SENSITIVITY_CASES.find((c) => c.id === caseId)?.gold ?? {};
      const experiments = ['profile-good', 'profile-mixed'].flatMap((profileId) =>
        Array.from({ length: 3 }, (_, rep) => {
          const accurate = profileId === 'profile-good';
          const scoredPointers = protocol === 'arrows' && !accurate;
          const observed = Object.fromEntries(Object.entries(gold).map(([key, truth]) => [
            key,
            scoredPointers ? 'partial' : accurate ? truth : (truth === 'absent' ? 'present' : caseId === 'S5' ? 'uncertain' : 'present'),
          ]));
          return {
            profileId, profileName: accurate ? 'Vision témoin' : 'Vision rapide',
            model: accurate ? 'vision-good:4b' : 'vision-fast:4b',
            method: 'direct-image-generative', repetition: rep + 1,
            status: 'success', durationMs: 37_000_000, providerDurationMs: accurate ? 60_000 : 5_000,
            ...(protocol === 'graph' ? { observations: observed } :
              { observations: Object.entries(observed).map(([key, choice]) => ({ key, choice,
                ...(scoredPointers ? { awardedPoints: caseId === 'D' ? 0.57 : 0.23, maxPoints: 0.68,
                  decisionSource: 'scored-proposal', teacherReviewRequested: false } : {}),
              })) }),
            ...(scoredPointers ? { score: null } : {}),
          };
        }));
      return { caseId, label: caseId, gold, experiments, summaries: [],
        referenceScore: protocol === 'reference' ? 10 : protocol === 'arrows' ? (caseId === 'D' ? 9.34 : 8.66) : 3,
        ...(protocol === 'arrows' ? { expectedPoints: { [SCIENTIFIC_DIAGRAM_LABEL_POINTER_TARGET]: caseId === 'D' ? 0.68 : 0 } } : {}),
        mutation: DIAGRAM_SENSITIVITY_CASES.find((c) => c.id === caseId)?.mutation ?? 'control',
        ...(protocol === 'semantic' ? { promptMode: 'standard' } : {}) };
    });
    const createdAt = '2026-11-10T' + (12 + index) + ':00:00Z';
    return {
      id: protocol + ':' + createdAt, protocol, state: 'finished', createdAt, savedAt: now,
      title: protocol === 'reference' ? 'Qualité graphique · A/B/C' : protocol === 'arrows' ? 'Traits de rappel · D/E'
        : protocol === 'semantic' ? 'Compréhension biologique · S0–S5' : 'Graphe des relations · S0–S5',
      plannedRepetitions: 3, profiles: ['Vision témoin', 'Vision rapide'], experimentCount: cases.length * 6,
      successfulCount: cases.length * 6, localOnly: true,
      report: {
        format: protocol === 'reference' || protocol === 'arrows' ? 'companion-scientific-diagram-fixture-report'
          : protocol === 'semantic' ? 'companion-scientific-diagram-sensitivity-report'
            : 'companion-scientific-diagram-blind-graph-report',
        createdAt, plannedRepetitions: 3, cases, localOnly: true,
        ...(protocol === 'graph' ? { promptVariant: 'baseline', statistics: [] } : {}),
        ...(protocol === 'semantic' ? { promptModes: ['standard'], statistics: [] } : {}),
      },
    };
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Laboratoire' }).waitFor();
  const storeCampaigns = async (campaigns: typeof inputs) => page.evaluate(async (items) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('companion-correcteur-devoir', 7);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const transaction = database.transaction('diagram-lab-archive', 'readwrite');
    for (const item of items) transaction.objectStore('diagram-lab-archive').put(item);
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    database.close();
  }, campaigns);
  await storeCampaigns(inputs);

  await page.getByRole('button', { name: 'Laboratoire' }).click();
  await page.getByRole('navigation', { name: 'Espaces de l’évaluation' }).getByRole('button', { name: 'Tests', exact: true }).click();
  await page.getByRole('group', { name: 'Parcours de test' })
    .getByRole('button', { name: /Schémas scientifiques/ }).click();
  await page.getByRole('navigation', { name: 'Espaces de l’évaluation' })
    .getByRole('button', { name: 'Campagnes' }).click();
  await page.getByRole('button', { name: 'Archives scientifiques' }).click();

  const journal = page.getByRole('region', { name: 'Campagnes de test scientifiques' });
  const recordedCampaigns = journal.getByRole('group', { name: 'Campagnes enregistrées' }).getByRole('button');
  await expect(recordedCampaigns.first()).toContainText('Graphe des relations');
  const overview = journal.getByRole('region', { name: 'Bilan des batteries scientifiques' });
  await expect(overview.locator('.diagram-lab-readiness-stat').nth(0)).toContainText('4');
  await expect(overview.locator('.diagram-lab-readiness-stat').nth(1)).toContainText('2');
  await expect(overview.locator('.diagram-lab-readiness-stat').nth(2)).toContainText('7/7');
  await expect(overview.getByText(/candidats avec sept axes/)).toBeVisible();
  await overview.getByRole('button', { name: 'Voir le radar à sept axes' }).click();
  await expect(page.getByRole('navigation', { name: 'Espaces de l’évaluation' })
    .getByRole('button', { name: 'Radars' })).toHaveAttribute('aria-current', 'page');
  const radar = journal.getByRole('region', { name: 'Radar des candidats scientifiques' });
  await expect(radar.getByRole('img', { name: /Comparaison radar/ })).toBeVisible();
  await expect(radar.getByRole('region', { name: 'Classement des candidats' }).getByText('2 candidat(s) classable(s)')).toBeVisible();
  await expect(radar.getByLabel('Choisir un LLM')).toHaveValue('profile-good');
  await expect(radar.getByRole('region', { name: 'Bilan du LLM sélectionné' })).toContainText('Note globale');
  await expect(radar.locator('.diagram-radar-score-coverage')).toContainText('7 / 7');
  await radar.getByLabel('Choisir un LLM').selectOption('profile-mixed');
  await expect(radar.getByRole('region', { name: 'Bilan du LLM sélectionné' })).toContainText('Vision rapide');
  await radar.getByLabel('Choisir un LLM').selectOption('profile-good');
  await radar.getByLabel('Priorité du classement').selectOption('balanced');
  await radar.getByText('Pondérations et méthode de calcul').click();
  await expect(radar.getByRole('slider', { name: 'Poids : Correspondance des légendes' })).toHaveValue('1');
  await radar.getByRole('group', { name: 'Axe à examiner' }).getByRole('button', { name: 'Précision de lecture' }).click();
  await expect(radar.getByText('Précision de lecture A/B/C')).toBeVisible();
  await expect(radar.getByText('Précision de lecture D/E')).toBeVisible();
  await radar.getByRole('group', { name: 'Axe à examiner' }).getByRole('button', { name: 'Correspondance des légendes' }).click();
  await expect(radar.getByText('Correspondance D/E : accord catégoriel exact (points non disponibles)', { exact: true }).first()).toBeVisible();
  await radar.getByLabel('Choisir un LLM').selectOption('profile-mixed');
  await expect(radar.locator('.diagram-radar-axis-score')).toHaveText('75 / 100');
  await expect(radar.getByText(/Écart moyen des points D−E : 0,34 \/ 0,68 pt/)).toBeVisible();
  await expect(radar.getByText('Accord catégoriel exact (indicateur complémentaire)', { exact: true })).toBeVisible();
  await radar.getByLabel('Choisir un LLM').selectOption('profile-good');
  await radar.getByRole('button', { name: 'Consulter la campagne' }).first().click();
  await expect(journal.getByRole('group', { name: 'Campagnes enregistrées' }).getByRole('button', { name: /Traits de rappel/ })).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  await page.getByRole('navigation', { name: 'Espaces de l’évaluation' }).getByRole('button', { name: 'Tests', exact: true }).click();
  await page.getByRole('navigation', { name: 'Espaces de l’évaluation' })
    .getByRole('button', { name: 'Radars' }).click();
  await page.getByRole('article', { name: 'Schémas scientifiques' }).getByRole('button', { name: 'Détail du radar' }).click();
  const reopened = page.getByRole('region', { name: 'Radar des candidats scientifiques' });
  await expect(reopened.getByRole('region', { name: 'Classement des candidats' }).getByText('2 candidat(s) classable(s)')).toBeVisible();
  await expect(reopened.getByLabel('Priorité du classement')).toHaveValue('balanced');
  await reopened.getByLabel('Regrouper les candidats').selectOption('method');
  await expect(reopened.getByText(/aucune mesure de graphe n’est attribuée artificiellement/)).toBeVisible();

  // Successful passages can include a target that still requires review.
  const pointerCampaign = inputs.find(item => item.protocol === 'arrows')!;
  const altered = pointerCampaign.report.cases.find(item => item.caseId === 'E')!;
  const targetRun = altered.experiments.find(item => item.profileId === 'profile-mixed' && item.repetition === 1)!;
  if (!Array.isArray(targetRun.observations)) throw new Error('D/E requires target observations');
  const target = targetRun.observations.find(item => item.key === SCIENTIFIC_DIAGRAM_LABEL_POINTER_TARGET)!;
  target.teacherReviewRequested = true;
  await storeCampaigns([pointerCampaign]);
  await page.reload();
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  const nav = page.getByRole('navigation', { name: 'Espaces de l’évaluation' });
  await nav.getByRole('button', { name: 'Radars' }).click();
  await page.getByRole('article', { name: 'Schémas scientifiques' }).getByRole('button', { name: 'Détail du radar' }).click();
  await reopened.getByLabel('Regrouper les candidats').selectOption('model');
  await reopened.getByLabel('Choisir un LLM').selectOption('profile-mixed');
  await reopened.getByRole('group', { name: 'Axe à examiner' }).getByRole('button', { name: 'Correspondance des légendes' }).click();
  await expect(reopened.locator('.diagram-radar-axis-score')).toHaveText('75 / 100');
  await expect(reopened.getByText(/Vérification humaine demandée : 1\//)).toBeVisible();
  const numericalSource = reopened.locator('.diagram-radar-source').filter({ hasText: 'Points de fidélité au barème' });
  const categoricalSource = reopened.locator('.diagram-radar-source').filter({ hasText: 'Accord catégoriel exact' });
  await expect(categoricalSource.getByRole('button', { name: 'Consulter la campagne' })).toBeVisible();
  await expect(reopened.getByRole('button', { name: 'Lancer le test manquant' })).toHaveCount(0);
  await numericalSource.getByRole('button', { name: 'Consulter la campagne' }).click();
  await expect(journal.getByRole('group', { name: 'Campagnes enregistrées' }).getByRole('button', { name: /Traits de rappel/ }))
    .toHaveAttribute('aria-pressed', 'true');
});

test('radar is reachable from the general evaluation notebook without a previous science campaign', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  await page.getByRole('navigation', { name: 'Espaces de l’évaluation' }).getByRole('button', { name: 'Tests', exact: true }).click();
  const nav = page.getByRole('navigation', { name: 'Espaces de l’évaluation' });
  await nav.getByRole('button', { name: 'Campagnes' }).click();
  await page.getByRole('button', { name: 'Archives scientifiques' }).click();
  await expect(nav.getByRole('button', { name: 'Campagnes' })).toHaveAttribute('aria-current', 'page');
  await nav.getByRole('button', { name: 'Radars' }).click();
  await page.getByRole('article', { name: 'Schémas scientifiques' }).getByRole('button', { name: 'Détail du radar' }).click();
  const journal = page.getByRole('region', { name: 'Campagnes de test scientifiques' });
  await expect(journal.getByRole('region', { name: 'Radar des candidats scientifiques' })).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Radars' })).toHaveAttribute('aria-current', 'page');
  await expect(journal.getByRole('tab', { name: /Radar des candidats/ })).toHaveCount(0);
  await nav.getByRole('button', { name: 'Tests' }).click();
  await expect(page.getByRole('group', { name: 'Parcours de test' })
    .getByRole('button', { name: /Schémas scientifiques/ })).toHaveAttribute('aria-pressed', 'true');
  await nav.getByRole('button', { name: 'Campagnes' }).click();
  await page.getByRole('button', { name: 'Archives scientifiques' }).click();
  await expect(journal.getByText('Aucun résultat pour ce filtre')).toBeVisible();
  await nav.getByRole('button', { name: 'Radars' }).click();
  await page.getByRole('article', { name: 'Schémas scientifiques' }).getByRole('button', { name: 'Détail du radar' }).click();
  await expect(journal.getByRole('region', { name: 'Radar des candidats scientifiques' })).toBeVisible();
});
