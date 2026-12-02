import { expect, test } from '@playwright/test';
import { openActiveAssignment } from './helpers/teacher-workspace';

test('navigue entre huit copies de statuts variés en gardant compteur et rail synchronisés', async ({ page }) => {
  await page.goto('/');
  await openActiveAssignment(page);

  await page.evaluate(async () => {
    localStorage.setItem('companion-correcteur:auto-background-correction:v1', 'false');
    const request = indexedDB.open('companion-correcteur-devoir', 7);
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rubric = { title: 'Biologie', criteria: [{ id: 'c1', title: 'Critère', description: '', maxPoints: 10 }] };
    const image = { fileName: 'copie.png', mimeType: 'image/png', base64: 'aA==' };
    const proposal = { summary: 'Proposition prête à vérifier.', criteria: [{ criterionId: 'c1', points: 8, rationale: 'Raisonnement correct', evidence: 'Élément présent', pageNumber: 1, confidence: 'high' }], questionsForTeacher: [], finalScore: 8 };
    const makeJob = (id: string, status: string, date: string, completedCriteria: number) => ({
      id, assignmentId: 'assignment-default', label: id, question: 'Question de biologie', rubric,
      correctionMode: 'integrated', images: [image], originalImages: [image], subjectImages: [],
      detectTeacherAnnotations: false, annotationInkColor: 'none', annotationInkColorApplied: true,
      visionModel: 'vision', analysisModel: 'analysis', thinking: false, createdAt: date, updatedAt: date,
      status, phase: status === 'processing' ? 'reading' : 'complete', completedPages: 0,
      completedCriteria, totalCriteria: 1, transcription: 'Réponse', partialCriteria: completedCriteria ? proposal.criteria : [],
      proposal: status === 'pending' || status === 'processing' ? null : proposal,
      reviewDraft: [], teacherQuestionsDraft: '', error: null, imageFingerprint: null,
    });
    const transaction = database.transaction(['background-corrections', 'local-corrections'], 'readwrite');
    const jobs = transaction.objectStore('background-corrections');
    jobs.put(makeJob('01-reprendre', 'needs-review', '2026-11-01T08:00:00.000Z', 0));
    jobs.put(makeJob('02-verifier', 'ready', '2026-11-01T08:01:00.000Z', 1));
    jobs.put(makeJob('03-analyse', 'processing', '2026-11-01T08:02:00.000Z', 0));
    jobs.put(makeJob('04-attente', 'pending', '2026-11-01T08:03:00.000Z', 0));
    const corrections = transaction.objectStore('local-corrections');
    for (let index = 5; index <= 8; index += 1) {
      const date = '2026-11-0' + (index - 4) + 'T09:00:00.000Z';
      corrections.put({
        id: '0' + index + '-archive', label: '0' + index + '-archivée', rubricTitle: rubric.title,
        rubricFingerprint: 'fingerprint', createdAt: date, updatedAt: date,
        assignmentId: 'assignment-default', assignmentTitle: 'Devoir de biologie',
        snapshot: {
          assignmentTitle: 'Devoir de biologie', question: 'Question de biologie', rubric, proposal,
          review: [{ criterionId: 'c1', points: 8, teacherPoints: 8, teacherComment: '', decision: 'accepted', confidence: 'high', rationale: 'Correct', evidence: 'Présent' }],
          teacherQuestions: '', images: [image], originalImages: [image], subjectImages: [],
          subjectTranscription: null, transcription: 'Réponse', correctionMode: 'integrated', maximumPoints: 10,
        },
      });
    }
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    database.close();
  });

  await page.reload();
  await openActiveAssignment(page);
  await page.getByRole('tab', { name: /Copies/ }).click();
  await page.locator('.copy-overview-filters').getByRole('button', { name: /À vérifier/ }).click();
  await page.locator('.copy-overview-grid li').filter({ hasText: '01-reprendre' }).getByRole('button', { name: 'Vérifier la copie', exact: true }).click();

  await expect(page.locator('.copy-review-position-label')).toHaveText('Copie 1 / 8');
  await expect(page.locator('.copy-review-identity-title h2')).toHaveText('01-reprendre');
  await expect(page.getByRole('button', { name: 'Modifier le nom de l’étudiant' })).toHaveCSS('border-top-width', '0px');
  await expect(page.locator('#student-label')).toHaveCount(0);
  await expect(page.locator('.copy-review-grade-caption')).toHaveText('Évaluation');
  await expect(page.locator('.copy-review-header-score')).toHaveText('Note indisponible');
  await page.getByRole('button', { name: 'Modifier le nom de l’étudiant' }).click();
  await expect(page.getByRole('textbox', { name: 'Nom de l’étudiant' })).toBeFocused();
  await page.getByRole('textbox', { name: 'Nom de l’étudiant' }).press('Escape');
  await expect(page.locator('.copy-review-identity-title h2')).toHaveText('01-reprendre');
  await expect(page.locator('.copy-review-picker option:checked')).toContainText('01-reprendre');

  // Returning to the list must preserve the teacher's explicitly selected view.
  await page.getByRole('tab', { name: /Copies/ }).click();
  const search = page.getByRole('searchbox', { name: 'Rechercher par nom d’étudiant ou libellé' });
  await search.fill('01-reprendre');
  const selectedFilter = page.locator('.copy-overview-filters').getByRole('button', { name: /À vérifier/ });
  await selectedFilter.click();
  await page.locator('.copy-overview-grid li').filter({ hasText: '01-reprendre' }).getByRole('button', { name: 'Vérifier la copie', exact: true }).click();
  await page.getByRole('tab', { name: /Copies/ }).click();
  await expect(search).toHaveValue('01-reprendre');
  await expect(selectedFilter).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.copy-review-header')).toHaveCount(0);
  await page.locator('.copy-overview-grid li').filter({ hasText: '01-reprendre' }).getByRole('button', { name: 'Vérifier la copie', exact: true }).click();
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: 'Réglages IA' }).click();
  await page.getByRole('button', { name: 'Retour à mon travail' }).click();
  await expect(page.locator('.copy-review-identity-title h2')).toHaveText('01-reprendre');
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: 'Mes devoirs' }).click();
  await page.getByRole('button', { name: /Reprendre le devoir/ }).click();
  await expect(page.locator('.copy-review-identity-title h2')).toHaveText('01-reprendre');
  await page.getByRole('tab', { name: /Copies/ }).click();
  await expect(search).toHaveValue('01-reprendre');
  await search.fill('');
  await page.locator('.copy-overview-grid li').filter({ hasText: '01-reprendre' }).getByRole('button', { name: 'Vérifier la copie', exact: true }).click();

  // A teacher rename must update the active copy, rail and breadcrumb, then survive
  // leaving the review and a complete reload of IndexedDB-backed state.
  await page.getByRole('button', { name: 'Modifier le nom de l’étudiant' }).click();
  await page.getByRole('textbox', { name: 'Nom de l’étudiant' }).fill('Copie renommée par le professeur');
  await page.getByRole('textbox', { name: 'Nom de l’étudiant' }).press('Enter');
  await expect(page.locator('.copy-review-identity-title h2')).toHaveText('Copie renommée par le professeur');
  await expect(page.locator('.copy-review-picker option:checked')).toContainText('Copie renommée par le professeur');
  await expect(page.locator('.teacher-breadcrumb [aria-current="page"]')).toHaveText('Copie renommée par le professeur');
  await page.getByRole('tab', { name: /Copies/ }).click();
  await expect(page.locator('.copy-overview-grid')).toContainText('Copie renommée par le professeur');
  await page.reload();
  await openActiveAssignment(page);
  await page.getByRole('tab', { name: /Copies/ }).click();
  await page.locator('.copy-overview-filters').getByRole('button', { name: /À vérifier/ }).click();
  await page.locator('.copy-overview-grid li').filter({ hasText: 'Copie renommée par le professeur' })
    .getByRole('button', { name: 'Vérifier la copie', exact: true }).click();
  await expect(page.locator('.copy-review-identity-title h2')).toHaveText('Copie renommée par le professeur');
  await expect(page.locator('.teacher-breadcrumb [aria-current="page"]')).toHaveText('Copie renommée par le professeur');
  // A persisted processing copy is recovered as failed after reload, so it is prioritized for retry.
  const expectedLabels = ['03-analyse', '02-verifier', '04-attente', '08-archivée', '07-archivée', '06-archivée', '05-archivée'];
  for (let index = 0; index < expectedLabels.length; index += 1) {
    const nextButton = page.locator('.copy-review-header button[aria-label="Copie suivante"]');
    await expect(nextButton, 'La navigation doit rester disponible avant d’ouvrir ' + expectedLabels[index]).toBeVisible();
    await expect(nextButton, 'La copie suivante doit être accessible : ' + expectedLabels[index]).toBeEnabled();
    await nextButton.click();
    await expect(page.locator('.copy-review-position-label')).toHaveText('Copie ' + (index + 2) + ' / 8');
    await expect(page.locator('.copy-review-picker option:checked')).toContainText(expectedLabels[index]);
  }
  await expect(page.getByRole('button', { name: 'Copie suivante' })).toBeDisabled();
  // Editing the last opened correction keeps the navigation independent of identity changes.
  await page.getByRole('button', { name: 'Modifier le nom de l’étudiant' }).click();
  await page.getByRole('textbox', { name: 'Nom de l’étudiant' }).fill('Étudiant identifié');
  await page.getByRole('textbox', { name: 'Nom de l’étudiant' }).press('Enter');
  await expect(page.locator('.copy-review-identity-title h2')).toHaveText('Étudiant identifié');
  await expect(page.locator('.copy-review-picker option:checked')).toContainText('Étudiant identifié');
  await expect(page.locator('.teacher-breadcrumb [aria-current="page"]')).toHaveText('Étudiant identifié');

  await page.getByRole('tab', { name: /Copies/ }).click();
  await page.locator('.copy-overview-filters').getByRole('button', { name: /Corrigées/ }).click();
  await expect(page.locator('.copy-overview-grid')).toContainText('Étudiant identifié');
  await page.reload();
  await openActiveAssignment(page);
  await page.getByRole('tab', { name: /Copies/ }).click();
  await page.locator('.copy-overview-filters').getByRole('button', { name: /Corrigées/ }).click();
  await page.locator('.copy-overview-grid li').filter({ hasText: 'Étudiant identifié' })
    .getByRole('button', { name: /Consulter la correction/ }).click();
  await expect(page.locator('.copy-review-identity-title h2')).toHaveText('Étudiant identifié');
  await expect(page.locator('.teacher-breadcrumb [aria-current="page"]')).toHaveText('Étudiant identifié');
});
