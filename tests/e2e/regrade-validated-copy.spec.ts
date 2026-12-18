import { expect, test } from '@playwright/test';

for (const { staleAttempt, batch } of [
  { staleAttempt: false, batch: false }, { staleAttempt: true, batch: false }, { staleAttempt: true, batch: true },
]) {
test(batch ? 'a batch reuses imported pages and sends the saved assignment instruction to every latest copy'
  : `a validated copy uses the edited rubric (${staleAttempt ? 'existing stale attempt' : 'first attempt'})`, async ({ page }) => {
  await page.route('https://ai.example/**', (route) => route.abort());
  if (batch) await page.route('http://localhost:11434/**', route => route.abort());
  await page.goto('/');
  await page.evaluate(async ({ staleAttempt, batch }) => {
    const request = indexedDB.open('companion-correcteur-devoir', 7);
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains('local-corrections')) {
          const store = request.result.createObjectStore('local-corrections', { keyPath: 'id' });
          store.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
        if (!request.result.objectStoreNames.contains('background-corrections')) {
          const store = request.result.createObjectStore('background-corrections', { keyPath: 'id' });
          store.createIndex('assignmentId', 'assignmentId', { unique: false });
          store.createIndex('status', 'status', { unique: false });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        }
      };
    });

    const historicalRubric = {
      title: 'Barème initial',
      criteria: [{ id: 'old-criterion', title: 'Ancien critère', description: '', maxPoints: 4 }],
    };
    const image = {
      base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMQ6dH4DwADSAHIPzDQUwAAAABJRU5ErkJggg==',
      mimeType: 'image/png', fileName: 'copie-archivee.png',
    };
    const criterion = {
      criterionId: 'old-criterion', points: 3, teacherPoints: 3, teacherComment: '',
      decision: 'accepted', confidence: 'high', evidence: 'Ancienne preuve', rationale: '',
    };
    const transaction = database.transaction(['local-corrections', 'background-corrections'], 'readwrite');
    transaction.objectStore('local-corrections').put({
      id: 'validated-copy', label: 'Copie déjà validée',
      rubricTitle: 'Barème initial', rubricFingerprint: 'initial-4-points',
      createdAt: '2026-11-01T09:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z',
      assignmentId: 'assignment-default', assignmentTitle: 'Biologie',
      snapshot: {
        assignmentTitle: 'Biologie', question: 'Consigne initiale',
        rubric: historicalRubric,
        proposal: {
          summary: 'Proposition initiale', criteria: [criterion],
          finalScore: 3, questionsForTeacher: [],
        },
        review: [criterion], teacherQuestions: '',
        images: [image], originalImages: [image],
        transcription: 'Ancienne lecture', subjectImages: [], subjectTranscription: null,
        correctionMode: 'integrated', maximumPoints: 4,
      },
    });
    if (batch) {
      const store = transaction.objectStore('local-corrections');
      const read = store.get('validated-copy');
      read.onsuccess = () => store.put({ ...read.result, id: 'other-copy', label: 'Deuxième copie',
        snapshot: { ...read.result.snapshot, images: [{ ...image, fileName: 'autre-copie.png' }] },
      });
    }
    if (staleAttempt) {
      transaction.objectStore('background-corrections').put({
        id: 'stale-attempt', assignmentId: 'assignment-default', regradeOfCorrectionId: 'validated-copy',
        label: 'Tentative précédente', rubric: historicalRubric, question: 'Consigne initiale',
        correctionMode: 'integrated', images: [image], originalImages: [image], subjectImages: [],
        detectTeacherAnnotations: false, annotationInkColor: 'none', annotationInkColorApplied: true,
        visionModel: 'vision-model', analysisModel: 'analysis-model', thinking: false,
        createdAt: '2026-11-01T11:00:00.000Z', updatedAt: '2026-11-01T11:00:00.000Z',
        status: 'ready', phase: 'complete', completedPages: 1, completedCriteria: 1, totalCriteria: 1,
        transcription: 'Ancienne lecture', partialCriteria: [criterion],
        proposal: { summary: 'Ancienne proposition', criteria: [criterion], finalScore: 3, questionsForTeacher: [] },
        reviewDraft: [criterion], teacherQuestionsDraft: 'Ancienne question',
        error: null, imageFingerprint: null,
      });
    }
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    database.close();

    localStorage.setItem('companion-correcteur:assignments:v1', JSON.stringify([{
      id: 'assignment-default', title: 'Biologie', question: 'Consigne actuelle',
      correctionMode: 'integrated', kind: 'standard',
      rubric: {
        title: 'Barème actualisé',
        criteria: [{ id: 'new-criterion', title: 'Nouveau critère', description: '', maxPoints: 10 }],
      },
    }]));
    localStorage.setItem('companion-correcteur:active-assignment:v1', 'assignment-default');
    localStorage.setItem('companion-correcteur:auto-background-correction:v1', 'false');
    if (batch) localStorage.setItem('companion:correction-ai:v1', JSON.stringify({
      primary: { provider: 'ollama', model: 'analysis-model', address: 'http://localhost:11434', token: '' },
      transcription: 'vision-model', adopted: [],
    }));
    localStorage.setItem('companion-correcteur:ollama-configuration:v1', JSON.stringify({
      endpoint: 'https://ai.example', apiCompatible: true,
      apiKey: 'test-token', visionModel: 'vision-model', analysisModel: 'analysis-model',
    }));
  }, { staleAttempt, batch });

  await page.reload();
  await page.getByRole('button', { name: /Reprendre le devoir/ }).click();
  await expect(page.getByRole('heading', { name: 'Suivi des copies' })).toBeVisible();
  if (batch) {
    await page.getByRole('button', { name: 'Consigne du devoir' }).click();
    const dialog = page.getByRole('dialog', { name: 'Consigne du devoir' });
    await expect(dialog.getByLabel('Consigne de correction')).toHaveValue('Consigne actuelle');
    await dialog.getByLabel('Consigne de correction').fill('Examen en temps limité. Ne pénalisez pas la forme si le sens est clair.');
    await dialog.getByRole('button', { name: 'Enregistrer et recorriger (2)', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(async () => page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('companion-correcteur-devoir', 7);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const transaction = db.transaction(['local-corrections', 'background-corrections'], 'readonly');
      const read = (store: string) => new Promise<any[]>((resolve, reject) => {
        const request = transaction.objectStore(store).getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const [copies, attempts] = await Promise.all([read('local-corrections'), read('background-corrections')]);
      db.close();
      const profiles = JSON.parse(localStorage.getItem('companion-correcteur:assignments:v1') ?? '[]');
      return {
        saved: profiles.find((row: { id: string }) => row.id === 'assignment-default')?.question,
        attempts: attempts.map(job => [job.regradeOfCorrectionId, job.question.includes('Examen en temps limité'),
          job.images.length, !job.holdForTeacher]).sort(([a], [b]) => String(a).localeCompare(String(b))),
        originalScores: copies.filter(copy => ['validated-copy', 'other-copy'].includes(copy.id))
          .map(copy => copy.snapshot?.proposal.finalScore),
      };
    })).toEqual({
      saved: 'Examen en temps limité. Ne pénalisez pas la forme si le sens est clair.',
      attempts: [['other-copy', true, 1, true], ['validated-copy', true, 1, true]],
      originalScores: [3, 3],
    });
    return;
  }
  await page.locator('.copy-overview-filters').getByRole('button', { name: /Corrigées/ }).click();
  await expect(page.getByRole('button', { name: 'Recorriger', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Consulter la correction' }).click();
  await expect(page.getByRole('button', { name: 'Recorriger la copie' })).toBeVisible();

  // Merely opening an old archive must not revert the teacher's current rubric.
  const currentRubricBefore = await page.evaluate(() => {
    const profiles = JSON.parse(localStorage.getItem('companion-correcteur:assignments:v1') ?? '[]');
    return profiles.find((profile: { id: string }) => profile.id === 'assignment-default')?.rubric.title;
  });
  expect(currentRubricBefore).toBe('Barème actualisé');

  // Leaving the old review must restore an editable rubric, not lock the
  // assignment into its historical saved version.
  await page.getByRole('tab', { name: 'Barème' }).click();
  await expect(page.locator('#rubric-title')).toHaveValue('Barème actualisé');
  await page.locator('#rubric-title').fill('Barème actualisé corrigé');
  await expect.poll(async () => page.evaluate(() => {
    const profiles = JSON.parse(localStorage.getItem('companion-correcteur:assignments:v1') ?? '[]');
    return profiles.find((profile: { id: string }) => profile.id === 'assignment-default')?.rubric.title;
  })).toBe('Barème actualisé corrigé');

  await page.getByRole('tab', { name: 'Copies' }).click();
  await page.locator('.copy-overview-filters').getByRole('button', { name: /Corrigées/ }).click();
  await page.getByRole('button', { name: 'Consulter la correction' }).click();
  await page.getByRole('button', { name: 'Recorriger la copie' }).click();
  await expect.poll(async () => page.evaluate(async () => {
    const request = indexedDB.open('companion-correcteur-devoir', 7);
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const transaction = db.transaction(['background-corrections', 'local-corrections'], 'readonly');
    const jobsRequest = transaction.objectStore('background-corrections').getAll();
    const correctionRequest = transaction.objectStore('local-corrections').get('validated-copy');
    const jobs = await new Promise<Array<{
      regradeOfCorrectionId?: string;
      rubric: { title: string; criteria: Array<{ id: string }> };
      images: Array<{ base64: string }>;
    }>>((resolve, reject) => {
      jobsRequest.onsuccess = () => resolve(jobsRequest.result);
      jobsRequest.onerror = () => reject(jobsRequest.error);
    });
    const historical = await new Promise<{ snapshot: { rubric: { title: string }; proposal: { finalScore: number } } }>((resolve, reject) => {
      correctionRequest.onsuccess = () => resolve(correctionRequest.result);
      correctionRequest.onerror = () => reject(correctionRequest.error);
    });
    db.close();
    const attempt = jobs.find((job) => job.regradeOfCorrectionId === 'validated-copy');
    return {
      currentRubric: attempt?.rubric.title ?? null,
      criterionId: attempt?.rubric.criteria[0]?.id ?? null,
      pages: attempt?.images.length ?? 0,
      attemptCount: jobs.filter((job) => job.regradeOfCorrectionId === 'validated-copy').length,
      archivedRubric: historical.snapshot.rubric.title,
      previousScore: historical.snapshot.proposal.finalScore,
    };
  })).toEqual({
    currentRubric: 'Barème actualisé corrigé',
    criterionId: 'new-criterion',
    pages: 1,
    attemptCount: 1,
    archivedRubric: 'Barème initial',
    previousScore: 3,
  });
});
}
