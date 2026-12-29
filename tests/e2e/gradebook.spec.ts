import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
import { expect, test, type Page } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

// The demo is rendered before the local persistence effect can be observed.
async function waitForSavedDemo(page: Page) {
  await page.waitForFunction(() => {
    const saved = localStorage.getItem('companion-correcteur:assignments:v1');
    return saved !== null && JSON.parse(saved).some((item: { id: string }) => item.id === 'assignment-default');
  });
}

test('l’action Barème ignore la dernière page du devoir historique', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('rowheader').getByRole('button', { name: 'Devoir de biologie' }).click();
  await page.getByRole('button', { name: 'Corriger avec l’IA' }).click();
  await expect(page.getByRole('heading', { name: 'Suivi des copies' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Fil d’Ariane' }).getByText('Mon carnet de notes').click();
  await page.getByRole('button', { name: 'Barème', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Rubriques du devoir' }).getByRole('button', { name: 'Barème', pressed: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Devoir et barème' })).toBeVisible();
});

test('la pagination des notes suit la largeur et conserve la correction visible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.gb-list')).toBeVisible();
  await waitForSavedDemo(page);
  await page.evaluate(() => {
    const key = 'companion-correcteur:assignments:v1';
    const [source] = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify(Array.from({ length: 7 }, (_, i) => ({
      ...source, id: i ? 'test-' + i : source.id, title: 'Évaluation ' + (7 - i),
      assessmentDate: '2026-10-0' + (i + 1), assessmentType: 'TP',
    }))));
  });
  await page.reload();
  await page.getByRole('button', { name: 'Tableau des notes' }).click();
  const next = page.getByRole('button', { name: 'Page suivante' });
  const back = page.getByRole('button', { name: 'Page précédente' });
  const columns = page.locator('.gb-marks thead th');
  const fits = async () => {
    await expect.poll(() => page.locator('.gb-scroll').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  };
  await expect(columns).toHaveCount(2);
  await expect(back).toBeDisabled();
  for (let i = 1; i <= 7; i++) {
    await expect(columns.last()).toContainText('Évaluation ' + i);
    await fits();
    if (i < 7) await next.click();
  }
  await expect(next).toBeDisabled();
  await back.click();
  await expect(columns.last()).toContainText('Évaluation 6');
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(columns).toHaveCount(3);
  await expect(columns.nth(1)).toContainText('Évaluation 6');
  await back.click();
  await expect(columns).toHaveCount(6);
  await fits();
  await page.setViewportSize({ width: 768, height: 900 });
  await expect(columns).toHaveCount(4);
  await fits();
});

test('carnet V5 · création contextualisée, notes, statistiques et reprise locale', async ({ page }) => {
  await page.goto('/');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const home = page.getByRole('navigation', { name: 'Fil d’Ariane' }).getByRole('button', { name: 'Mon carnet de notes' });
  await expect(page.getByRole('heading', { name: 'Mon carnet de notes', exact: true })).toBeVisible();
  await expect(page.locator('.gb-cover').getByText('Compagnon', { exact: true })).toHaveCount(0);
  await expect(page.locator('.topbar')).toHaveCount(0);
  await expect(page.locator('.gb-cover').getByRole('button', { name: 'Tableau des notes' })).toBeVisible();
  await expect(page.locator('.gb-head').getByRole('button', { name: /Nouvelle correction/ })).toBeVisible();
  await expect(page.locator('.gb-sheet h2')).toHaveCount(0);
  await button('L2').click();
  await page.getByRole('button', { name: /^TP / }).click();
  await page.getByRole('button', { name: /Nouvelle correction/ }).click();
  await expect(page.getByRole('dialog').getByLabel('Type d’évaluation')).toHaveValue('TP');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Niveau')).toHaveValue('L2');
  await dialog.getByLabel('Classe ou groupe').fill('Groupe B');
  await dialog.getByLabel('Date de l’évaluation').fill('2025-11-07');
  await dialog.getByLabel('Intitulé du devoir').fill('TP de microscopie');
  await button('Créer la correction').click();
  await expect(page.locator('.topbar')).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Outils du carnet' }).getByRole('button', { name: 'Paramètres généraux' })).toBeVisible();
  const tabs = page.getByRole('navigation', { name: 'Rubriques du devoir' });
  await expect(tabs.getByRole('button', { name: 'Barème' })).toHaveAttribute('aria-pressed', 'true');
  await expect(button('Saisie des notes')).toBeDisabled();
  await expect(button('Statistiques')).toBeDisabled();
  await expect(page.locator('.gb-context dd')).toHaveText(['2025 – 2026', 'Groupe B', 'L2', 'TP']);
  await page.getByLabel('Intitulé de la question 1').fill('Observation');
  await expect(button('Saisie des notes')).toBeEnabled();
  await home.click();
  const row = page.getByRole('row', { name: /TP de microscopie/ });
  const actions = row.getByRole('group', { name: 'Actions pour TP de microscopie' });
  await expect(actions.getByRole('button')).toHaveCount(5);
  for (const label of ['Saisir les notes', 'Statistiques', 'Barème', 'Dupliquer sans les copies', 'Supprimer']) {
    const action = actions.getByRole('button', { name: label, exact: true });
    await expect(action).toHaveAttribute('title', label);
    await expect(action.locator('svg')).toBeVisible();
  }
  await actions.getByRole('button', { name: 'Barème' }).press('Enter');
  await expect(page.getByLabel('Intitulé de la question 1')).toHaveValue('Observation');
  await home.click();
  await button('Saisir les notes').click();
  await expect(page.locator('.voice-shortcut')).toContainText('Espace');
  await expect(page.locator('.topbar')).toHaveCount(0);
  const context = page.getByRole('navigation', { name: 'Fil d’Ariane' });
  await expect(context.getByRole('button')).toHaveCount(2);
  await expect(context.getByRole('button', { name: 'Modifier le type d’évaluation' })).toBeVisible();
  await expect(context.locator('dt')).toHaveText(['Année', 'Classe ou groupe', 'Niveau', 'Type d’évaluation']);
  await expect(context.locator('dd')).toHaveText(['2025 – 2026', 'Groupe B', 'L2', 'TP']);
  await expect(context.locator('.gb-index dd')).toHaveText(['2025 – 2026', 'Groupe B']);
  await expect(context.locator('.gb-meta dd')).toHaveText(['L2', 'TP']);
  await expect(context.locator('.gb-meta > div').first()).toHaveCSS('border-top-width', '0px');
  await expect(page.locator('.gb-title time')).toHaveText('7 novembre 2025');
  await expect(button('Saisie des notes')).toHaveCSS('writing-mode', 'vertical-rl');
  const name = page.getByLabel('Nom de la copie');
  await name.fill('Mia');
  await name.press('Enter');
  await page.getByLabel(/1\. Observation/).fill('0');
  await page.getByLabel(/1\. Observation/).press('Enter');
  await button('Statistiques').click();
  await expect(context.locator('dd')).toHaveText(['2025 – 2026', 'Groupe B', 'L2', 'TP']);
  await expect(button('Statistiques')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.topbar')).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Outils du carnet' }).getByRole('button', { name: /^Notifications/ })).toBeVisible();
  await expect(page.locator('.voice-results-kpis')).toContainText('1 / 1');
  await expect(page.getByRole('heading', { name: 'Résultats par question' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Résultats par question' }).getByRole('row', { name: /Observation/ })).toContainText('0 / 1');
  await expect(page.getByRole('region', { name: 'Résultats par question' }).getByRole('row', { name: /Observation/ })).toContainText('0 %');
  await button('Saisie des notes').click();
  await expect(page.getByRole('heading', { name: 'Points · Mia' })).toBeVisible();
  await tabs.getByRole('button', { name: 'Barème' }).click();
  await expect(page.getByLabel('Intitulé de la question 1')).toBeDisabled();
  await button('Statistiques').click();
  await expect(page.locator('.voice-results-kpis')).toContainText('1 / 1');
  await tabs.getByRole('button', { name: 'Barème' }).click();
  await button('Saisie des notes').click();
  await expect(page.getByLabel(/1\. Observation/)).toHaveValue('0');
  await page.getByLabel('Nom de la copie').fill('Lina');
  await page.getByLabel('Nom de la copie').press('Enter');
  await page.getByLabel(/1\. Observation/).fill('0.5');
  await page.getByLabel(/1\. Observation/).press('Enter');
  await expect(page.getByLabel(/1\. Observation/)).toHaveAccessibleDescription(/Sur 1 point\b/);
  const toolbar = page.locator('.voice-notebook-navigation');
  await expect(toolbar).toContainText('2/2 copies notées');
  await expect(toolbar.getByRole('progressbar')).toHaveAttribute('value', '2');
  await expect(toolbar.locator('figure')).toHaveCount(0);
  await expect(toolbar.getByText('Exporter vers Excel')).toBeVisible();
  expect(await toolbar.evaluate(el => el.clientHeight)).toBeLessThan(80);
  const columns = page.locator('.voice-notebook-list-head');
  await expect(columns.locator('span')).toHaveText(['Élève', 'Note']);
  await expect(columns).toHaveCSS('background-color', 'rgb(240, 238, 236)');
  const ring = () => page.locator('.voice-notebook-grading').evaluate(el => getComputedStyle(el, '::after').backgroundImage);
  expect(await ring()).toContain('linear-gradient');
  await expect(page.locator('.voice-student h3')).toHaveCSS('font-size', '24px');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(toolbar.getByRole('progressbar')).toBeVisible();
  expect(await ring()).not.toContain('linear-gradient');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1280, height: 720 });
  const changeType = async (target: string) => {
    await button('Modifier le type d’évaluation').click();
    const editor = page.getByRole('dialog', { name: 'Modifier le type d’évaluation' });
    await editor.getByLabel('Type d’évaluation').selectOption(target);
    await editor.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(editor).toHaveCount(0);
    await expect(context.locator('.gb-assessment-type')).toHaveText(target);
  };
  await changeType('À classer');
  await home.click();
  await expect(page.getByRole('button', { name: /^À classer 1/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(row.getByRole('combobox')).toHaveCount(0);
  await actions.getByRole('button', { name: 'Voir les notes' }).click();
  await changeType('Examen final');
  await home.click();
  await expect(page.getByRole('button', { name: /^À classer / })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: /^Examen final 1/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(row.getByRole('combobox')).toHaveCount(0);
  await expect(button('L2')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('Classe ou groupe')).toHaveValue('Groupe B');
  await expect(button('2025 – 2026')).toHaveAttribute('aria-pressed', 'true');
  await button('Tableau des notes').click();
  await expect(page.getByRole('row', { name: /Mia/ })).toContainText('0,00 / 1');
  await expect(page.getByRole('row', { name: /Lina/ })).toContainText('0,50 / 1');
  await expect(page.getByRole('row', { name: /Moyenne/ })).toContainText('0,25 / 1');
  await button('Statistiques').click();
  await expect(page.locator('.voice-results-kpis')).toContainText('2 / 2');
  await home.click();
  await expect(button('Tableau des notes')).toHaveAttribute('aria-pressed', 'true');
  await button('L3').click();
  await expect(page.getByText('TP de microscopie')).toHaveCount(0);
});

test('carnet V5 · la liste avancée et le carnet restent accessibles avec le Laboratoire', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('companion:workspace-visibility:v1',
    JSON.stringify({ laboratory: true, radar: true, observability: true })));
  await page.goto('/');
  await page.getByRole('button', { name: 'Mon carnet de notes' }).click();
  await expect(page.getByRole('button', { name: 'Tableau des notes' })).toBeVisible();
  await page.getByRole('button', { name: 'Retour à la liste avancée' }).click();
  await expect(page.getByRole('heading', { name: 'Mes devoirs' })).toBeVisible();
});

test('les pages du devoir utilisent la largeur du carnet, sans perdre les intercalaires', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto('/');
  const home = page.locator('.gradebook');
  await expect(home).toBeVisible();
  const bounds = (await home.boundingBox())!;
  const opened = page.locator('.gb-open');
  const sameWidth = async () => {
    await expect(opened).toBeVisible();
    const detail = (await opened.boundingBox())!;
    expect(Math.abs(detail.x - bounds.x)).toBeLessThan(3);
    expect(detail.width).toBeGreaterThanOrEqual(bounds.width - 3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1920);
  };
  await page.getByRole('button', { name: 'Saisir les notes', exact: true }).click();
  await sameWidth();
  const rubriques = page.getByRole('navigation', { name: 'Rubriques du devoir' });
  await rubriques.getByRole('button', { name: 'Statistiques' }).click();
  await sameWidth();
  await page.getByRole('navigation', { name: 'Fil d’Ariane' }).getByRole('button', { name: 'Mon carnet de notes' }).click();
  await page.getByRole('button', { name: /Nouvelle correction/ }).click();
  await page.getByRole('dialog').getByLabel('Intitulé du devoir').fill('Devoir de démonstration');
  await page.getByRole('button', { name: 'Créer la correction', exact: true }).click();
  await sameWidth();
  await expect(rubriques.getByRole('button', { name: 'Barème' })).toBeVisible();
});

test('le carnet ouvert conserve ses rubriques sur téléphone et revient au barème du devoir', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Saisir les notes', exact: true }).click();
  const tabs = page.getByRole('navigation', { name: 'Rubriques du devoir' });
  const roster = page.locator('.voice-notebook-roster');
  const grading = page.locator('.voice-notebook-grading');
  const left = await roster.boundingBox();
  const right = await grading.boundingBox();
  expect(left!.x + left!.width).toBeLessThanOrEqual(right!.x + 1);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(tabs.getByRole('button', { name: 'Statistiques' })).toHaveCSS('writing-mode', 'horizontal-tb');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await tabs.getByRole('button', { name: 'Barème' }).click();
  await expect(tabs.getByRole('button', { name: 'Barème', pressed: true })).toBeVisible();
  await expect(page.locator('.gb-open .gb-title')).toContainText('Devoir de biologie');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('le classement reste intact en cas d’échec et peut être repris sur un autre devoir', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('table', { name: 'Corrections' }).waitFor();
  await waitForSavedDemo(page);
  await page.evaluate(() => {
    const key = 'companion-correcteur:assignments:v1';
    const [active] = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify([active, { ...active, id: 'other', title: 'Histologie' }]));
  });
  await page.reload();
  const row = page.getByRole('row', { name: /Histologie/ });
  await expect(row.getByRole('combobox')).toHaveCount(0);
  await row.getByRole('button', { name: 'Saisir les notes' }).click();
  await page.getByRole('button', { name: 'Modifier le type d’évaluation' }).click();
  const dialog = page.getByRole('dialog', { name: 'Modifier le type d’évaluation' });
  const select = dialog.getByLabel('Type d’évaluation');
  await expect(select).toHaveValue('À classer');
  await select.selectOption('TP');
  await dialog.getByRole('button', { name: 'Annuler' }).click();
  const type = page.locator('.gb-assessment-type');
  await expect(type).toHaveText('À classer');
  await page.getByRole('button', { name: 'Modifier le type d’évaluation' }).click();
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'companion-correcteur:assignments:v1') {
        Storage.prototype.setItem = save;
        throw new DOMException('QuotaExceededError');
      }
      save.call(this, key, value);
    };
  });
  await select.selectOption('TP');
  await dialog.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Impossible d’enregistrer le classement');
  await expect(type).toHaveText('À classer');
  await dialog.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(type).toHaveText('TP');
  await page.getByRole('navigation', { name: 'Fil d’Ariane' }).getByRole('button', { name: 'Mon carnet de notes' }).click();
  await expect(page.getByRole('button', { name: /^TP 1/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(row).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: /^TP 1/ }).click();
  await row.getByRole('button', { name: 'Saisir les notes' }).click();
  await expect(type).toHaveText('TP');
});

test('le dernier devoir entièrement noté peut être supprimé sans recréer le devoir exemple', async ({ page }) => {
  const profilesKey = 'companion-correcteur:assignments:v1';
  const activeKey = 'companion-correcteur:active-assignment:v1';
  const bookKey = 'companion-correcteur:voice-notebook:v1:assignment-default';
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Devoir de biologie' })).toBeVisible();
  await waitForSavedDemo(page);
  await page.evaluate(({ profilesKey, bookKey }) => {
    const [profile] = JSON.parse(localStorage.getItem(profilesKey)!);
    const questions = profile.rubric.criteria.map(({ id, title, maxPoints }: { id: string; title: string; maxPoints: number }) => ({ id, label: title, maxPoints }));
    localStorage.setItem(bookKey, JSON.stringify({
      assignmentId: profile.id, revision: 1, questions, activeCopyId: 'mia',
      copies: [{ id: 'mia', label: 'Mia', points: Object.fromEntries(questions.map(({ id }: { id: string }) => [id, 1])) }],
    }));
  }, { profilesKey, bookKey });
  await page.reload();
  const row = page.getByRole('row', { name: /Devoir de biologie/ });
  await expect(row).toContainText('1/1 copie notée');
  await expect(row.getByRole('button', { name: 'Voir les notes', exact: true })).toBeVisible();
  const remove = row.getByRole('button', { name: 'Supprimer', exact: true });
  await expect(remove).toBeEnabled();
  await remove.click();
  const dialog = page.getByRole('dialog', { name: 'Supprimer ce devoir ?' });
  await expect(dialog).toContainText('Les corrections déjà archivées seront conservées');
  await expect(dialog).toContainText('Les points du Carnet vocal de ce devoir seront supprimés');
  await dialog.getByRole('button', { name: 'Annuler' }).click();
  await expect(row).toBeVisible();
  await remove.click();
  await dialog.getByRole('button', { name: 'Supprimer le devoir', exact: true }).click();
  const empty = page.getByText('Aucun devoir pour le moment.', { exact: false });
  await expect(empty).toBeVisible();
  expect(await page.evaluate(({ profilesKey, activeKey, bookKey }) => [
    localStorage.getItem(profilesKey), localStorage.getItem(activeKey), localStorage.getItem(bookKey),
  ], { profilesKey, activeKey, bookKey })).toEqual(['[]', null, null]);
  const tools = page.getByRole('group', { name: 'Outils du carnet' });
  await expect(page.locator('.topbar')).toHaveCount(0);
  await expect(tools.getByRole('button', { name: /^Notifications/ })).toBeVisible();
  await tools.getByRole('button', { name: 'Paramètres généraux' }).click();
  await page.getByRole('dialog', { name: 'Paramètres généraux' }).getByRole('button', { name: 'Réglages IA' }).click();
  await expect(page.getByRole('heading', { name: 'Réglages de l’intelligence artificielle' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByText('Mon carnet de notes').click();
  await expect(empty).toBeVisible();
  await page.goto('/#/devoir/assignment-default/bareme');
  await page.reload();
  await expect(empty).toBeVisible();
  await expect(page).toHaveURL(/#\/devoirs$/);
  await expect(tools.getByRole('button', { name: 'Paramètres généraux' })).toBeVisible();
  expect(await page.evaluate(key => localStorage.getItem(key), profilesKey)).toBe('[]');

  await page.getByRole('button', { name: /Nouvelle correction/ }).click();
  await page.getByLabel('Intitulé du devoir').fill('Nouveau départ');
  await page.getByRole('button', { name: 'Créer la correction', exact: true }).click();
  await expect(page.getByLabel('Intitulé de la question 1')).toBeVisible();
  await page.getByRole('navigation', { name: 'Fil d’Ariane' }).getByRole('button', { name: 'Mon carnet de notes' }).click();
  await expect(page.getByRole('row', { name: /Nouveau départ/ })).toHaveCount(1);
  await page.reload();
  await expect(page.getByRole('row', { name: /Nouveau départ/ })).toHaveCount(1);
  await expect(row).toHaveCount(0);
});

test('l’intercalaire suit la classe de chaque année sans modifier les noms enregistrés', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.gb-list')).toBeVisible();
  await waitForSavedDemo(page);
  await page.evaluate(() => {
    const key = 'companion-correcteur:assignments:v1';
    const [source] = JSON.parse(localStorage.getItem(key)!);
    const common = { ...source, educationLevel: 'L1', assessmentType: 'TP' };
    localStorage.setItem(key, JSON.stringify([
      { ...common, title: 'ADN', classLabel: 'F', assessmentDate: '2026-12-14' },
      { ...common, id: 'next-year', title: 'Génétique', classLabel: 'Groupe B', assessmentDate: '2027-09-15' },
    ]));
  });
  await page.reload();
  const years = page.getByRole('navigation', { name: 'Année universitaire' });
  const group = years.getByRole('combobox', { name: 'Classe ou groupe' });
  for (const [year, value, label, title] of [
    ['2027 – 2028', 'Groupe B', 'Groupe B', 'Génétique'],
    ['2026 – 2027', 'F', 'Classe F', 'ADN'],
  ]) {
    const tab = years.getByRole('button', { name: year, exact: true });
    await tab.click();
    await expect(tab).toHaveAttribute('aria-pressed', 'true');
    await expect(group).toHaveValue(value);
    await expect(group.locator('option:checked')).toHaveText(label);
    await expect(page.getByRole('rowheader').getByRole('button', { name: title })).toBeVisible();
  }
});

async function seedArchivedCopies(page: Page, count: number) {
  await page.evaluate(async count => {
    const key = 'companion-correcteur:assignments:v1';
    const assignments = JSON.parse(localStorage.getItem(key)!);
    const [assignment] = assignments;
    assignment.simpleRubric = true;
    localStorage.setItem(key, JSON.stringify(assignments));
    const rubric = assignment.rubric as { title: string; criteria: Array<{ id: string; maxPoints: number }> };
    const tasks = rubric.criteria.map(({ id, maxPoints }, index) => ({
      criterionId: id, points: 0, teacherPoints: index === 0 ? maxPoints / 2 : 0,
      teacherComment: '', evidence: '', rationale: 'Justification fictive', confidence: 'high', decision: 'adjusted',
    }));
    const total = tasks.reduce((sum, item) => sum + item.teacherPoints, 0);
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('companion-correcteur-devoir');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const tx = db.transaction('local-corrections', 'readwrite');
      for (let i = 0; i < count; i++) tx.objectStore('local-corrections').put({
        id: `archive-mia-${i}`, assignmentId: assignment.id, assignmentTitle: assignment.title, label: i ? `Copie ${i}` : 'Mia',
        createdAt: '2026-12-16T08:00:00Z', updatedAt: '2026-12-16T08:00:00Z', rubricTitle: rubric.title,
        rubricFingerprint: 'synthetic', snapshot: {
          assignmentTitle: assignment.title, rubric, question: 'Question fictive',
          proposal: { criteria: tasks, finalScore: total, summary: '', questionsForTeacher: [] }, review: tasks,
          teacherQuestions: '', transcription: null, subjectImages: [], subjectTranscription: null,
          maximumPoints: rubric.criteria.reduce((sum, item) => sum + item.maxPoints, 0), correctionMode: 'integrated',
          images: [{ base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC', mimeType: 'image/png', fileName: 'mia.png' }],
        },
      });
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally { db.close(); }
  }, count);
}

test('les notes finales restent lisibles au défilement de 18 copies corrigées', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await waitForSavedDemo(page);
  await seedArchivedCopies(page, 18);
  await page.reload();
  await page.getByRole('rowheader').getByRole('button', { name: 'Devoir de biologie' }).click();
  await page.getByRole('button', { name: 'Corriger avec l’IA', exact: true }).click();
  const rows = page.locator('.gb-open .copy-overview-grid .correction-series-card');
  await expect(rows).toHaveCount(18);
  await rows.last().scrollIntoViewIfNeeded();
  await expect(rows.last().getByText('Note finale')).toBeInViewport();
  expect(await rows.evaluateAll(items => items.every(item => {
    const row = item.getBoundingClientRect();
    const score = item.querySelector('.correction-series-card-score strong')!.getBoundingClientRect();
    return score.height > 0 && score.top >= row.top && score.bottom <= row.bottom;
  }))).toBe(true);
});

test('une correction archivée remonte dans le carnet, suit le barème de travail et rouvre le PDF historique', async ({ page }) => {
  await page.goto('/');
  await waitForSavedDemo(page);
  await seedArchivedCopies(page, 1);
  await page.reload();
  const assessment = page.getByRole('row', { name: /Devoir de biologie/ });
  await expect(assessment).toContainText('1/1 copie notée');
  await assessment.getByRole('rowheader').getByRole('button', { name: 'Devoir de biologie' }).click();
  await expect(page.locator('#voice-point-0')).toHaveValue('4');
  await expect(page.getByRole('button', { name: 'Corriger avec l’IA' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Exporter vers Excel' })).toBeVisible();
  await expect(page.locator('.teacher-workspace-navigation')).toHaveCount(0);
  await page.getByRole('navigation', { name: 'Rubriques du devoir' }).getByRole('button', { name: 'Statistiques', exact: true }).click();
  const row = page.getByRole('row', { name: /Mia/ });
  await expect(row).toContainText('4 / 20');
  await expect(page.getByRole('button', { name: /Excel/ })).toBeVisible();
  await page.getByRole('button', { name: /^Statistiques détaillées/ }).click();
  await page.getByRole('button', { name: 'Ajuster le barème' }).click();
  const dialog = page.getByRole('dialog', { name: 'Ajuster le barème' });
  await dialog.getByLabel(/Connaissances scientifiques : maximum/).fill('16');
  await dialog.getByRole('button', { name: 'Appliquer et recalculer' }).click();
  await page.getByRole('button', { name: /Retour aux résultats/ }).click();
  await expect(row).toContainText('8 / 28');
  await page.reload();
  await assessment.getByRole('button', { name: 'Voir les notes', exact: true }).click();
  await page.getByRole('navigation', { name: 'Rubriques du devoir' }).getByRole('button', { name: 'Statistiques', exact: true }).click();
  await expect(row).toContainText('8 / 28');
  await row.getByRole('button', { name: 'Ouvrir la copie corrigée de Mia' }).click();
  await expect(page.locator('.gb-open .copy-review-validation-bar')).toBeVisible();
  await expect(page.locator('.atelier-assignment-sidebar')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Télécharger la copie corrigée' })).toBeVisible();
  await expect(page.locator('.copy-review-validation-bar')).toContainText('4 / 20');

  // Coming back to grade entry may leave the immutable correction open in the workspace.
  // The rubric tab must switch to the live assignment before saving its metadata.
  const tabs = page.getByRole('navigation', { name: 'Rubriques du devoir' });
  await tabs.getByRole('button', { name: 'Saisie des notes', exact: true }).click();
  await tabs.getByRole('button', { name: 'Barème', exact: true }).click();
  await page.getByLabel('Intitulé du devoir', { exact: true }).fill('Biologie renommée');
  await tabs.getByRole('button', { name: 'Saisie des notes', exact: true }).click();
  await expect(page.locator('.gb-open .gb-title')).toContainText('Biologie renommée');
  await expect(page.locator('#voice-point-0')).toHaveValue('8');
  await page.getByRole('navigation', { name: 'Fil d’Ariane' }).getByRole('button', { name: 'Mon carnet de notes' }).click();
  const renamed = page.getByRole('rowheader').getByRole('button', { name: 'Biologie renommée', exact: true });
  await expect(renamed).toBeVisible();
  await page.reload();
  await renamed.click();
  await expect(page.locator('.gb-open .gb-title')).toContainText('Biologie renommée');
  await expect(page.locator('#voice-point-0')).toHaveValue('8');
  await tabs.getByRole('button', { name: 'Statistiques', exact: true }).click();
  await row.getByRole('button', { name: 'Ouvrir la copie corrigée de Mia' }).click();
  await expect(page.locator('.copy-review-validation-bar')).toContainText('4 / 20');
  await expect(page.getByRole('button', { name: 'Télécharger la copie corrigée' })).toBeVisible();
});

test('biologie · importer un lot depuis la saisie et revenir sans changer le mode professeur', async ({ page, browserName }) => {
  // This long journey imports two files, reloads and reopens the notebook,
  // validates a correction, exports it and recalculates the rubric. WebKit CI
  // has reached the 30 s test budget on the final tab click.
  if (browserName === 'webkit') test.setTimeout(60_000);
  await page.goto('/');
  await waitForSavedDemo(page);
  await page.evaluate(() => {
    const key = 'companion-correcteur:assignments:v1';
    const [demo] = JSON.parse(localStorage.getItem(key)!);
    demo.simpleRubric = true;
    demo.rubric = { title: 'Mitose', criteria: [{ id: 'phase', title: 'Décrire la prophase', description: 'Condensation', maxPoints: 4 }] };
    localStorage.setItem(key, JSON.stringify([demo]));
  });
  await page.reload();
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.getByRole('rowheader').getByRole('button', { name: 'Devoir de biologie' }).click();
  await button('Corriger avec l’IA').click();
  await expect(page.locator('.gb-open #teacher-copy-intake')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Fermer( l’ajout)?$/ })).toHaveCount(1);
  await expect(page.locator('.topbar')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Rubriques du devoir' }).getByRole('button')).toHaveCount(4);
  await expect(button('Correction IA')).toHaveAttribute('aria-pressed', 'true');
  await expect(button('Réglages IA')).toBeVisible();
  const buffer = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jxioAAAAASUVORK5CYII=', 'base64');
  await page.locator('#teacher-copy-intake-files').setInputFiles(['Mia', 'Paul'].map(name => ({ name: name + '.png', mimeType: 'image/png', buffer })));
  await button('Ajouter sans corriger').click();
  await expect(page.locator('.copy-overview-grid .correction-series-card')).toHaveCount(2);
  await button('Retour à la saisie des notes').click();
  await expect(button('Exporter vers Excel')).toBeVisible();
  await expect(page.locator('.voice-notebook-overview')).toContainText('2 copies à suivre');
  await button('Suivi des copies (2)').click();
  await expect(page.locator('.copy-overview-grid .correction-series-card')).toHaveCount(2);
  await expect(page.locator('#teacher-copy-intake')).toHaveCount(0);
  await expect(page).toHaveURL(/\/copies\?carnet=1$/);
  await page.reload();
  await expect(page.locator('.gb-open .copy-overview-grid .correction-series-card')).toHaveCount(2);
  await expect(page.locator('.atelier-assignment-sidebar')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('companion:workspace-visibility:v1') ?? '{}').laboratory)).toBeFalsy();

  // Simulate only the local model result, retaining the actual imported job and rubric.
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('companion-correcteur-devoir');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const tx = db.transaction(['background-corrections', 'background-correction-overviews'], 'readwrite');
    const store = tx.objectStore('background-corrections');
    const read = store.getAll();
    read.onsuccess = () => {
      const job = read.result.find(item => item.label === 'Mia.png');
      const criteria = [{ criterionId: 'phase', points: 3, rationale: 'Correct', evidence: 'Condensation', pageNumber: 1, confidence: 'high' }];
      const updated = { ...job, label: 'Mia', status: 'ready', phase: 'complete', completedCriteria: 1, completedPages: 1,
        partialCriteria: criteria, proposal: { criteria, summary: 'Condensation', questionsForTeacher: [], finalScore: 3 } };
      store.put(updated);
      tx.objectStore('background-correction-overviews').put({ ...updated, imagesDeferred: true, images: updated.images.map((image: { mimeType: string; fileName?: string }) => ({ mimeType: image.mimeType, fileName: image.fileName, base64: '' })), originalImages: [], subjectImages: [] });
    };
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });
  await button('Retour à la saisie des notes').click();
  await page.goto('/');
  await page.reload();
  await button('Saisir les notes').click();
  await expect(page.locator('.voice-notebook-overview')).toContainText('2 copies à suivre');
  await button('Suivi des copies (2)').click();
  await page.locator('.copy-overview-grid .correction-series-card').filter({ hasText: 'Mia' }).getByRole('button').first().click();
  await expect(button('Accepter toutes les notes et revenir aux notes')).toBeEnabled();
  await button('Accepter toutes les notes et revenir aux notes').click();
  const confirmBulk = page.getByRole('dialog', { name: 'Valider sans tout vérifier ?' });
  await expect(confirmBulk).toBeVisible();
  await confirmBulk.getByRole('button', { name: 'Revenir aux points à vérifier' }).click();
  await expect(page.locator('.copy-review-validation-bar')).toContainText('Note proposée');
  await button('Retour à la saisie des notes').click();
  await expect(page.locator('#voice-point-0')).toHaveCount(0);
  await expect(page.locator('.voice-notebook-overview')).toContainText('2 copies à suivre');
  await button('Suivi des copies (2)').click();
  await page.locator('.copy-overview-grid .correction-series-card').filter({ hasText: 'Mia' }).getByRole('button').first().click();
  // Resume the same copy with the Laboratory enabled, when the default
  // landing view is the advanced list and the in-memory carnet session is gone.
  await expect(page).toHaveURL(/#\/devoir\/[^/]+\/copie\//);
  await page.evaluate(() => localStorage.setItem('companion:workspace-visibility:v1',
    JSON.stringify({ laboratory: true, radar: true, observability: true })));
  await page.reload();
  await expect(page.locator('.gb-open .copy-review-validation-bar')).toBeVisible();
  await expect(page.locator('.atelier-assignment-sidebar')).toHaveCount(0);
  await button('Accepter toutes les notes et revenir aux notes').click();
  await confirmBulk.getByRole('button', { name: 'Accepter les notes et valider' }).click();
  await expect(page.getByRole('navigation', { name: 'Rubriques du devoir' }).getByRole('button', { name: 'Statistiques', exact: true })).toBeVisible();
  await expect(page.locator('.topbar')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('companion:workspace-visibility:v1')!).laboratory)).toBe(true);
  await expect(page.locator('#voice-point-0')).toHaveValue('3');
  await expect(page.locator('#voice-notebook-points')).toContainText('Mia');
  await expect(page.locator('.voice-notebook-overview')).toContainText('1/2 copies notées');
  await expect(page.locator('.voice-notebook-overview')).not.toContainText('✓');
  await button('Exporter vers Excel').click();
  await expect(page.locator('.voice-results-kpis')).toContainText('1 / 2');
  await expect(page.getByText(/Export partiel · 1 copie reste à traiter/)).toBeVisible();
  await expect(button('Voir le suivi des copies')).toBeVisible();
  const downloaded = page.waitForEvent('download');
  await button('Télécharger un nouveau classeur').click();
  const file = await downloaded;
  const xml = strFromU8(unzipSync(await readFile((await file.path())!))['xl/worksheets/sheet1.xml']);
  expect(xml).toContain('Mia');
  expect(xml).toContain('<c r="B2"><v>3</v></c>');
  expect(xml).toContain('<c r="C2"><v>3</v></c>');
  expect(xml).not.toContain('Paul');
  await page.getByRole('navigation', { name: 'Rubriques du devoir' }).getByRole('button', { name: 'Barème', exact: true }).click();
  await expect(page.locator('.gb-open .simple-rubric')).toBeVisible();
  await expect(page.locator('.teacher-copy-rail')).toHaveCount(0);
  await expect(page.locator('.simple-rubric input').first()).toBeDisabled();
  await page.reload();
  await expect(page.locator('.gb-open .simple-rubric')).toBeVisible();
  await button('Ajuster le barème').click();
  const adjust = page.getByRole('dialog', { name: 'Ajuster le barème' });
  await adjust.getByLabel(/Décrire la prophase : maximum/).fill('8');
  await adjust.getByRole('button', { name: 'Appliquer et recalculer' }).click();
  await page.getByRole('navigation', { name: 'Rubriques du devoir' }).getByRole('button', { name: 'Saisie des notes' }).click();
  await expect(page.locator('#voice-point-0')).toHaveValue('6');

});

test('le titre et l’œil ouvrent la même saisie pour un barème simple déjà noté', async ({ page }) => {
  await page.goto('/');
  await waitForSavedDemo(page);
  await page.evaluate(() => {
    const key = 'companion-correcteur:assignments:v1';
    const [demo] = JSON.parse(localStorage.getItem(key)!);
    demo.simpleRubric = true;
    demo.title = 'Examen terminal';
    demo.rubric = { title: 'Biologie', criteria: [{ id: 'q1', title: 'Raisonnement', description: '', maxPoints: 20 }] };
    localStorage.setItem(key, JSON.stringify([demo]));
    localStorage.setItem('companion-correcteur:voice-notebook:v1:' + demo.id, JSON.stringify({
      assignmentId: demo.id, revision: 1, activeCopyId: 'exemple',
      questions: [{ id: 'q1', label: 'Raisonnement', maxPoints: 20 }],
      copies: [{ id: 'exemple', label: 'Copie exemple', points: { q1: 10.3 } }],
    }));
  });
  await page.reload();
  const row = page.getByRole('row', { name: /Examen terminal/ });
  for (const name of ['Examen terminal', 'Voir les notes']) {
    await expect(row).toContainText('1/1 copie notée');
    await row.getByRole('button', { name, exact: true }).click();
    await expect(page.locator('#voice-point-0')).toHaveValue('10,3');
    await expect(page.getByRole('button', { name: 'Corriger avec l’IA' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Exporter vers Excel' })).toBeVisible();
    await page.getByRole('button', { name: 'Mon carnet de notes', exact: true }).click();
  }
  await row.getByRole('button', { name: 'Voir les notes', exact: true }).click();
  const pencil = page.getByRole('button', { name: 'Renommer le devoir' });
  const dialog = page.getByRole('dialog', { name: 'Renommer le devoir' });
  const title = dialog.getByLabel('Intitulé du devoir');
  await pencil.click();
  await expect(title).toHaveValue('Examen terminal');
  await expect(dialog.getByRole('button', { name: 'Enregistrer' })).toBeDisabled();
  await title.fill('Titre annulé');
  await dialog.getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByRole('heading', { name: 'Examen terminal', exact: true })).toBeVisible();
  await pencil.click();
  await title.fill('  Examen de biologie  ');
  await dialog.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Examen de biologie', exact: true })).toBeVisible();
  await expect(page.locator('#voice-point-0')).toHaveValue('10,3');
  await page.getByRole('button', { name: 'Mon carnet de notes', exact: true }).click();
  await page.reload();
  await expect(page.getByRole('row', { name: /Examen de biologie/ })).toContainText('1/1 copie notée');
});

test('sujet séparé · joindre le sujet après les copies et réutiliser ses pages sans les compter comme copies', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/');
  await waitForSavedDemo(page);
  await page.evaluate(() => {
    const key = 'companion-correcteur:assignments:v1';
    const [demo] = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify([{ ...demo, correctionMode: 'separate' }]));
    localStorage.setItem('companion-correcteur:auto-background-correction:v1', 'false');
  });
  await page.reload();
  await page.getByRole('rowheader').getByRole('button', { name: 'Devoir de biologie' }).click();
  await page.getByRole('button', { name: 'Corriger avec l’IA' }).click();
  const panel = page.locator('#teacher-copy-intake');
  const subject = panel.locator('#teacher-copy-intake-subject');
  const add = panel.getByRole('button', { name: 'Ajouter sans corriger' });
  const image = (name: string) => ({ name, mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jxioAAAAASUVORK5CYII=', 'base64') });
  await expect(panel.getByRole('radio', { name: /Sujet fourni séparément/ })).toBeChecked();
  await panel.locator('#teacher-copy-intake-files').setInputFiles([image('Lila.png'), image('Marc.png')]);
  await expect(add).toBeDisabled();
  await expect(panel.getByRole('button', { name: 'Ajouter et corriger' })).toBeDisabled();
  await panel.getByRole('radio', { name: /Questions intégrées/ }).check();
  await expect(add).toBeEnabled();
  await expect(subject).toHaveCount(0);
  await panel.getByRole('radio', { name: /Sujet fourni séparément/ }).check();
  await subject.setInputFiles(image('Sujet.png'));
  await expect(panel).toContainText('Lila.png');
  await expect(panel).toContainText('Marc.png');
  await expect(add).toBeEnabled();
  await add.click();
  await expect(page.locator('.copy-overview-grid .correction-series-card')).toHaveCount(2);
  const saved = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('companion-correcteur-devoir');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      const request = db.transaction('background-corrections').objectStore('background-corrections').getAll();
      return await new Promise<(string | number)[][]>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result.map(job =>
          [job.correctionMode, job.subjectImages.length, job.subjectImages[0].fileName, job.images.length]));
        request.onerror = () => reject(request.error);
      });
    } finally { db.close(); }
  });
  expect(saved).toEqual([['separate', 1, 'Sujet.png', 1], ['separate', 1, 'Sujet.png', 1]]);
  await page.locator('.copy-overview-heading').getByRole('button', { name: /Ajouter des copies/ }).click();
  await expect(panel).toContainText('Sujet déjà disponible');
  await panel.getByRole('button', { name: 'Voir le sujet' }).click();
  const viewer = page.getByRole('dialog', { name: 'Visualiseur de la page 1' });
  await expect(viewer).toContainText('Sujet.png');
  await expect(viewer.getByRole('button', { name: /Tourner/ })).toHaveCount(0);
  await viewer.getByRole('button', { name: 'Fermer le visualiseur' }).click();
  await panel.locator('#teacher-copy-intake-files').setInputFiles(image('Paul.png'));
  await expect(add).toBeEnabled();
  await add.click();
  await expect(page.locator('.copy-overview-grid .correction-series-card')).toHaveCount(3);
  await page.getByRole('navigation', { name: 'Fil d’Ariane' }).getByText('Mon carnet de notes').click();
  await expect(page.locator('.gb-queue')).toContainText('3 en attente');
  await page.getByRole('button', { name: 'Suivre', exact: true }).click();
  await expect(page.locator('.copy-overview-grid .correction-series-card')).toHaveCount(3);
  await page.reload();
  await page.locator('.copy-overview-heading').getByRole('button', { name: /Ajouter des copies/ }).click();
  await expect(panel.getByRole('button', { name: 'Voir le sujet' })).toBeVisible();
  await subject.setInputFiles(image('Sujet-revu.png'));
  await panel.locator('#teacher-copy-intake-files').setInputFiles(image('Nina.png'));
  await add.click();
  const copies = page.locator('.copy-overview-grid .correction-series-card');
  await expect(copies).toHaveCount(4);
  await copies.filter({ hasText: 'Paul.png' }).getByRole('button', { name: 'Ouvrir', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Correction IA', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Retour aux copies', exact: true }).first().click();
  await page.locator('.copy-overview-heading').getByRole('button', { name: /Ajouter des copies/ }).click();
  await expect(panel).toContainText('Sujet-revu.png');
});

test('carnet · confirmer en bloc les sous-notes dont la preuve est incertaine', async ({ page }) => {
  await page.goto('/');
  await waitForSavedDemo(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.evaluate(async () => {
    const key = 'companion-correcteur:assignments:v1';
    const [demo] = JSON.parse(localStorage.getItem(key)!);
    const subcriteria = ['Observer', 'Expliquer'].map((title, i) => ({ id: 's' + i, title, description: title, maxPoints: 1 }));
    demo.simpleRubric = true;
    demo.rubric = { title: 'Barème test', criteria: [{ id: 'q1', title: 'Analyse', description: 'Analyse', maxPoints: 2, subcriteria }] };
    localStorage.setItem(key, JSON.stringify([demo]));
    const image = { mimeType: 'image/png', fileName: 'Mia.png', base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jxioAAAAASUVORK5CYII=' };
    const children = subcriteria.map(({ id, title, maxPoints }, i) => ({
      subcriterionId: id, title, maxPoints, points: i === 0 ? 0.75 : 0.5,
      evidence: 'Citation candidate.', rationale: 'Justification proposée.',
      evidenceStatus: 'needs-review', assessmentStatus: 'not-evaluated',
      questionForTeacher: 'Vérifiez la preuve de « Analyse / ' + title + ' » : citation absente, non littérale ou ne démontrant pas clairement l’attendu.',
    }));
    const criteria = [{
      criterionId: 'q1', points: 1.25, evidence: 'Citation candidate.', rationale: 'Explication facultative.', confidence: 'low',
      assessmentStatus: 'not-evaluated', subcriteria: children,
    }];
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('companion-correcteur-devoir');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const tx = db.transaction('background-corrections', 'readwrite');
    tx.objectStore('background-corrections').put({
      id: 'bulk-evidence-mia', assignmentId: demo.id, label: 'Mia', question: 'Interpréter.',
      rubric: demo.rubric, correctionMode: 'integrated', images: [image], originalImages: [image], subjectImages: [],
      visionModel: 'vision', analysisModel: 'analyse', status: 'ready', phase: 'complete',
      createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z',
      completedPages: 1, completedCriteria: 1, totalCriteria: 1, partialCriteria: criteria, notebookTextOnly: true,
      proposal: { criteria, finalScore: 1.25, questionsForTeacher: [], summary: 'Test.', scoreIncomplete: true },
    });
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });
  await page.reload();
  await button('Saisir les notes').click();
  await button('Suivi des copies (1)').click();
  await page.locator('.copy-overview-grid .correction-series-card').filter({ hasText: 'Mia' }).getByRole('button').first().click();
  const bar = page.locator('.copy-review-validation-bar');
  await expect(bar).toContainText('1,25 / 2');
  await expect(bar).toContainText('2 sous-note(s) proposée(s) avec une preuve à vérifier');
  const accept = bar.getByRole('button', { name: 'Confirmer toutes les notes proposées et revenir aux notes' });
  await accept.click();
  const dialog = page.getByRole('dialog', { name: 'Valider sans tout vérifier ?' });
  await expect(dialog).toContainText('ne marque pas les preuves comme vérifiées');
  await dialog.getByRole('button', { name: 'Revenir aux points à vérifier' }).click();
  await expect(bar).toContainText('preuves à vérifier');
  await accept.click();
  await dialog.getByRole('button', { name: 'Accepter les notes et valider' }).click();
  await expect(page.locator('#voice-point-0')).toHaveValue('0,75');
  await expect(page.locator('#voice-point-1')).toHaveValue('0,5');
  await expect.poll(() => page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('companion-correcteur-devoir');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      const records = await new Promise<Array<{ assignmentId?: string; label: string; snapshot?: { review: Array<{ criterionId: string; acceptedWithoutReview: boolean; subcriteria: Array<{ evidenceStatus: string; verificationSource?: string }> }> } }>>((resolve, reject) => {
        const request = db.transaction('local-corrections').objectStore('local-corrections').getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const [assignment] = JSON.parse(localStorage.getItem('companion-correcteur:assignments:v1')!);
      const correction = records.find(record => record.assignmentId === assignment.id && record.label === 'Mia' && record.snapshot);
      const row = correction?.snapshot?.review.find(item => item.criterionId === 'q1');
      return [row?.acceptedWithoutReview, row?.subcriteria.map(s => [s.evidenceStatus, s.verificationSource ?? null])];
    } finally { db.close(); }
  })).toEqual([true, [['needs-review', null], ['needs-review', null]]]);
});

test('carnet · vingt sous-questions alignées et accès direct aux copies depuis le barème', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  await waitForSavedDemo(page);
  await page.evaluate(() => {
    const key = 'companion-correcteur:assignments:v1';
    const [demo] = JSON.parse(localStorage.getItem(key)!);
    demo.simpleRubric = true;
    demo.rubric = { title: 'Mitose', criteria: Array.from({ length: 4 }, (_, i) => ({
      id: 'q' + i, title: 'Phase ' + (i + 1), description: 'Mitose', maxPoints: 5,
      subcriteria: Array.from({ length: 5 }, (_, j) => ({
        id: 's' + i + '-' + j, title: j ? 'Expliquer le mécanisme ' + j : 'Identifier les phases de la mitose et justifier chaque identification.',
        description: 'Cellule', maxPoints: 1,
      })),
    })) };
    localStorage.setItem(key, JSON.stringify([demo]));
  });
  await page.reload();
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Devoir de biologie').click();
  await page.locator('#voice-copy-name').fill('Copie 07');
  await page.locator('#voice-copy-name').press('Enter');
  const scores = page.locator('.voice-notebook-score input');
  await expect(scores).toHaveCount(5);
  expect(await scores.evaluateAll(nodes => new Set(nodes.map(node => node.getBoundingClientRect().x)).size)).toBe(1);
  await expect(page.locator('.voice-total')).toContainText('— / 20');
  await scores.first().fill('0');
  await scores.first().press('Enter');
  await expect(page.locator('.voice-total')).toContainText('0 / 20');
  const quick = page.getByRole('navigation', { name: 'Accès rapide aux questions' });
  await expect(quick).toBeInViewport();
  expect(await quick.evaluate(nav => nav.getBoundingClientRect().bottom <=
    document.querySelector('.voice-notebook-score input')!.getBoundingClientRect().top)).toBe(true);
  await page.setViewportSize({ width: 1366, height: 420 });
  await scores.last().evaluate(input => input.scrollIntoView({ block: 'end' }));
  await expect(quick).toBeInViewport();
  await button('Q4 · Phase 4').click();
  await expect(scores.first()).toBeInViewport();
  await expect(quick).toBeInViewport();
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(page.locator('#voice-point-19')).toBeVisible();
  await button('Toutes les questions').click();
  await expect(scores).toHaveCount(20);
  await expect(scores.first()).toHaveValue('0');
  await button('Barème').click();
  await button('Corriger avec l’IA').click();
  await expect(button('Correction IA')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'Suivi des copies' })).toBeVisible();
});

test('carnet · la liste de 32 copies défile sans déplacer le sujet et les actions', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  await page.getByRole('rowheader').getByRole('button', { name: 'Devoir de biologie' }).click();
  await page.getByRole('button', { name: 'Correction IA', exact: true }).click();
  const panel = page.locator('#teacher-copy-intake');
  await panel.getByRole('radio', { name: /Sujet fourni séparément/ }).check();
  const image = (name: string) => ({ name, mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jxioAAAAASUVORK5CYII=', 'base64') });
  await panel.locator('#teacher-copy-intake-subject').setInputFiles(image('Sujet.png'));
  await panel.locator('#teacher-copy-intake-files').setInputFiles(Array.from({ length: 32 }, (_, i) => image('Copie-' + (i + 1) + '.png')));
  const list = panel.getByRole('list', { name: 'Fichiers sélectionnés' });
  await expect(list.getByRole('listitem')).toHaveCount(32);
  const position = await list.evaluate(el => {
    el.scrollTop = el.scrollHeight;
    return el.scrollTop;
  });
  expect(position).toBeGreaterThan(0);
  await expect(panel.getByText('Copie-32.png', { exact: true })).toBeInViewport();
  await expect(panel.getByRole('button', { name: 'Remplacer le sujet' })).toBeInViewport();
  await expect(panel.getByRole('button', { name: 'Ajouter et corriger' })).toBeInViewport({ ratio: 1 });
});

test('carnet mobile · exemple identifiable et quatre rubriques réparties sur deux lignes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByText('Barème d’exemple', { exact: true })).toBeVisible();
  await expect(page.locator('.gb-tools kbd')).toHaveCount(0);
  await page.getByRole('rowheader').getByRole('button', { name: 'Devoir de biologie' }).click();
  const tabs = page.getByRole('navigation', { name: 'Rubriques du devoir' }).getByRole('button');
  await expect(tabs).toHaveCount(4);
  const positions = await tabs.evaluateAll(items => items.map(item => item.getBoundingClientRect().top));
  expect(positions[0]).toBe(positions[1]);
  expect(positions[2]).toBe(positions[3]);
  expect(positions[2]).toBeGreaterThan(positions[0]);
  await expect(page.locator('.voice-shortcut')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});


test('all notebook modal variants have definite usable heights in a short desktop window and after resize', async ({ page }) => {
  await page.setViewportSize({ width: 1152, height: 560 });
  await page.goto('/');
  // Reproduce the collapsed intrinsic-size behavior: only a dialog with the
  // shared explicit pixel sizing can escape this rule.
  await page.addStyleTag({ content: 'dialog.ds-dialog[open]:not([style*="--ds-dialog-height"]) { height: 0 !important; min-height: 0 !important; }' });
  const create = page.getByRole('button', { name: /Nouvelle correction/ });
  await create.focus();
  await create.click();
  const drawer = page.getByRole('dialog', { name: 'Nouvelle correction' });
  await expect(drawer).toHaveClass(/ds-dialog--drawer/);
  const field = drawer.getByLabel('Intitulé du devoir');
  await expect(field).toBeInViewport();
  await field.fill('Recette modale fictive');
  const submit = drawer.getByRole('button', { name: 'Créer la correction' });
  await submit.scrollIntoViewIfNeeded();
  await expect(submit).toBeInViewport();
  await expect(drawer.getByRole('heading', { name: 'Nouvelle correction' })).toBeInViewport();
  let bounds = await drawer.boundingBox();
  expect(bounds!.height).toBeGreaterThan(300);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(561);
  expect(Math.abs(bounds!.x + bounds!.width - 1152)).toBeLessThan(3);
  await page.setViewportSize({ width: 1152, height: 700 });
  await expect.poll(async () => (await drawer.boundingBox())!.height).toBeGreaterThan(650);
  await submit.click();
  await expect(drawer).toHaveCount(0);
  await expect(page.getByLabel('Intitulé de la question 1')).toBeVisible();
  await page.getByRole('navigation', { name: 'Fil d’Ariane' }).getByRole('button', { name: 'Mon carnet de notes' }).click();
  await page.getByRole('group', { name: 'Actions pour Recette modale fictive' }).getByRole('button', { name: 'Supprimer', exact: true }).click();
  const compact = page.getByRole('dialog', { name: 'Supprimer ce devoir ?' });
  bounds = await compact.boundingBox();
  expect(bounds!.height).toBeGreaterThan(150);
  await expect(compact.getByRole('button', { name: 'Annuler' })).toBeInViewport();
  await compact.getByRole('button', { name: 'Annuler' }).click();
  await page.getByRole('button', { name: 'Paramètres généraux' }).click();
  const wide = page.getByRole('dialog', { name: 'Paramètres généraux' });
  await expect(wide.getByRole('heading', { name: 'Paramètres généraux' })).toBeInViewport();
  const configuration = wide.getByRole('button', { name: 'Exporter la configuration' });
  await configuration.scrollIntoViewIfNeeded();
  await expect(configuration).toBeInViewport();
  await expect(wide.getByRole('button', { name: 'Fermer la fenêtre' })).toBeInViewport();
  await wide.getByRole('button', { name: 'Fermer la fenêtre' }).click();
  await expect(wide).toHaveCount(0);
});
