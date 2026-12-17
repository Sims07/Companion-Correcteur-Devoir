import { expect, test } from '@playwright/test';
import { openActiveAssignment } from './helpers/teacher-workspace.ts';

test('the teacher can arbitrate only the doubtful subcriterion without erasing its reliable sibling', async ({ page }) => {
  await page.goto('/');
  await openActiveAssignment(page);
  await page.evaluate(async () => {
    const request = indexedDB.open('companion-correcteur-devoir', 7);
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const subcriteria = [
      { subcriterionId:'unit-1', title:'Pression mesurée', points:1, maxPoints:1, evidence:'La pression est relevée.', rationale:'La mesure de pression satisfait cet attendu.', assessmentStatus:'evaluated', evidenceStatus:'located' },
      { subcriterionId:'unit-2', title:'Température relevée', points:1, maxPoints:1, evidence:'Preuve à vérifier sur la copie.', assessmentStatus:'not-evaluated', evidenceStatus:'needs-review', questionForTeacher:'Retrouver le relevé de température.' },
    ];
    const proposalCriterion = {
      criterionId:'measurements', points:2, rationale:'Vérification ciblée du relevé de température.',
      evidence:'La pression est relevée.', confidence:'low', assessmentStatus:'not-evaluated',
      questionForTeacher:'Retrouver le relevé de température.', subcriteria,
    };
    const rubric = {
      title:'Barème de physique',
      criteria:[{ id:'measurements', title:'Mesures expérimentales', description:'Relever les deux paramètres.', maxPoints:2,
        subcriteria:[
          {id:'unit-1',title:'Pression mesurée',description:'Pression mesurée',maxPoints:1},
          {id:'unit-2',title:'Température relevée',description:'Température mesurée',maxPoints:1},
        ],
      }],
    };
    const proposal = { summary:'Un sous-critère doit être vérifié.', criteria:[proposalCriterion], questionsForTeacher:[proposalCriterion.questionForTeacher], finalScore:2, scoreIncomplete:true };
    const snapshot = {
      assignmentTitle:'Essai de revue', question:'Quelles sont les mesures ?', rubric, proposal,
      review:[{ ...proposalCriterion, teacherPoints:2, teacherComment:'', decision:'pending' }],
      teacherQuestions:proposalCriterion.questionForTeacher,
      images:[{ base64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMQ6dH4DwADSAHIPzDQUwAAAABJRU5ErkJggg==', mimeType:'image/png', fileName:'copie.png' }],
      originalImages:[], transcription:'La pression est relevée.', subjectImages:[], subjectTranscription:null,
      correctionMode:'integrated', maximumPoints:2, hasScientificDiagrams:false,
    };
    const transaction = database.transaction('local-corrections','readwrite');
    transaction.objectStore('local-corrections').put({
      id:'review-subcriteria-case', label:'Copie sous-critères',
      rubricTitle:rubric.title, rubricFingerprint:'rubric-verification-test',
      createdAt:'2026-11-06T12:00:00.000Z', updatedAt:'2026-11-06T12:00:00.000Z',
      assignmentId:'assignment-default', assignmentTitle:'Essai de revue', snapshot,
    });
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    database.close();
    localStorage.setItem('companion-correcteur:assignments:v1',JSON.stringify([{
      id:'assignment-default',title:'Essai de revue',
      question:'Quelles sont les mesures ?', correctionMode:'integrated', rubric,
    }]));
    localStorage.setItem('companion-correcteur:active-assignment:v1','assignment-default');
  });
  await page.reload();
  await openActiveAssignment(page);
  await page.getByRole('tab', { name: /Copies/ }).click();
  await page.locator('.copy-overview-filters').getByRole('button', { name:/Corrigées/ }).click();
  await page.getByRole('button', { name:'Consulter la correction' }).click();
  const card = page.locator('.review-card').filter({ has: page.getByRole('heading', { name:'Mesures expérimentales' }) });
  await expect(page.getByText('1 sous-critère à vérifier sur la copie')).toBeVisible();
  await expect(page.locator('.review-analysis-summary')).toHaveCount(0);
  await expect(card.locator('.review-card-result > strong')).toHaveText('Note partielle');
  await expect(card.locator('.review-confirmation-action')).toHaveCount(0);
  const details = card.locator('details.review-evidence-details');
  await expect(details.getByText('La pression est relevée.', { exact: true }).first()).toBeHidden();
  await expect(details.getByText('Relever les deux paramètres.')).toBeHidden();
  await expect(card.locator('.review-evidence-breakdown').getByText('Retrouver le relevé de température.', { exact: true })).toBeVisible();
  await expect(card.getByRole('group', { name:'Arbitrage du sous-critère Pression mesurée' })).toHaveCount(0);
  const pending = card.getByRole('group', { name:'Arbitrage du sous-critère Température relevée' });
  await expect(pending.getByRole('button', { name:'Confirmer 1 pt' })).toBeVisible();
  await pending.getByRole('button', { name:'Refuser · 0 pt' }).click();
  await expect(card.getByText('1 / 2', { exact:true }).first()).toBeVisible();
  await expect(card.locator('.review-evidence-item.is-pending')).toHaveCount(0);
  await expect(card.locator('.review-evidence-breakdown')).toContainText('Points retirés dans ce critère');
  await expect(card.locator('.review-evidence-breakdown')).not.toContainText('Pression mesurée');
  await details.locator('summary').click();
  await expect(card.getByText('Vérifié par le professeur')).toBeVisible();
  await expect(details.getByText('La mesure de pression satisfait cet attendu.')).toBeVisible();
  await expect(card.getByRole('group', { name:'Arbitrage du sous-critère Température relevée' })).toHaveCount(0);
  await card.getByText('Modifier les points par sous-critère ou ajouter un commentaire').click();
  const notes = card.getByRole('group', { name: 'Notes des sous-critères' });
  await expect(card.getByLabel('Votre note')).toHaveCount(0);
  await notes.getByLabel('Température relevée').fill('0.5');
  await expect(notes.getByLabel('Pression mesurée')).toHaveValue('1');
  await expect(card.locator('.review-card-result > strong')).toHaveText('1,5 / 2');
  await expect(notes.getByText('1,5 / 2 pts')).toBeVisible();
  await notes.getByLabel('Température relevée').fill('4');
  await expect(notes.getByRole('status')).toContainText('Saisissez entre 0 et 1 pt');
  await expect(card.locator('.review-card-result > strong')).toHaveText('1,5 / 2');
  await notes.getByLabel('Pression mesurée').focus();
  await expect(notes.getByLabel('Température relevée')).toHaveValue('0.5');
  await card.getByRole('button', { name: /Confirmer la note modifiée/ }).click();
  await page.locator('.copy-review-validation-bar').getByRole('button', { name: /^Valider et/ }).click();
  await expect.poll(() => page.evaluate(async () => {
    const request = indexedDB.open('companion-correcteur-devoir', 7);
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const read = database.transaction('local-corrections').objectStore('local-corrections').get('review-subcriteria-case');
      const record = await new Promise((resolve, reject) => {
        read.onsuccess = () => resolve(read.result);
        read.onerror = () => reject(read.error);
      }) as { snapshot?: { review: Array<{ teacherPoints: number; subcriteria: Array<{ points: number }> }> } };
      return record.snapshot?.review.map(row => ({ total: row.teacherPoints, scores: row.subcriteria.map(score => score.points) }));
    } finally { database.close(); }
  })).toEqual([{ total: 1.5, scores: [1, 0.5] }]);


});
