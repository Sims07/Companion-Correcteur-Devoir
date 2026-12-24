import { expect, test } from '@playwright/test';
import { openCustomTests } from './helpers/evaluation-models.ts';

// Browser-level test of the native HTML input, not of Apple's OS-level menu.
test('the laboratory accepts a simulated scan without keeping a file or exposing the probe in teacher mode', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Laboratoire' }).click();
  await openCustomTests(page);
  const probe = page.locator('details').filter({ has: page.getByText('Test de numérisation depuis l’iPhone', { exact: true }) });
  await probe.locator('summary').click();
  const input = probe.getByLabel('Sélection native (PDF ou image)');
  await expect(input).toBeVisible();
  const file = { name: 'scan-test.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7') };
  await input.setInputFiles(file);
  await expect(probe.getByRole('status')).toContainText('scan-test.pdf · application/pdf · 8 octets');
  await expect(input).toHaveValue('');
  await input.setInputFiles(file);
  await expect(probe.getByRole('status')).toContainText('Fichier reçu par le navigateur');
  await probe.getByRole('button', { name: 'Effacer le résultat du test' }).click();
  await expect(probe.getByRole('status')).toContainText('En attente');
  await page.getByRole('button', { name: 'Paramètres généraux' }).click();
  const settings = page.getByRole('dialog', { name: 'Paramètres généraux' });
  await settings.getByRole('switch', { name: 'Mode Laboratoire' }).uncheck();
  await settings.getByRole('button', { name: 'Fermer la fenêtre' }).click();
  await expect(probe).toHaveCount(0);
});

test.describe('Relais Rust HTTPS réel', () => {
  test.use({ ignoreHTTPSErrors: true });
  test('appaire deux navigateurs, transfère les octets et nettoie la session', async ({ page, browser, request }) => {
    const relay = process.env.SCAN_RELAY_TEST_URL;
    const secret = process.env.SCAN_RELAY_TEST_TOKEN;
    test.skip(!relay || !secret, 'Relais HTTPS disponible dans le workflow dédié');
    await page.goto('/');
    await page.getByRole('button', { name: 'Laboratoire' }).click();
    await openCustomTests(page);
    const probe = page.locator('details').filter({ has: page.getByText('Transfert depuis un smartphone (relais local)', { exact: true }) });
    await probe.locator('summary').click();
    await probe.getByLabel('Adresse HTTPS du relais').fill(relay!);
    await probe.getByLabel('Jeton du relais').fill(secret!);
    await probe.getByRole('button', { name: 'Vérifier le relais' }).click();
    await expect(probe.getByRole('status')).toContainText('Relais accessible');
    await probe.getByRole('button', { name: 'Créer un QR code' }).click();
    await expect(probe.getByRole('img', { name: 'QR code d’appairage du smartphone' })).toBeVisible();
    const url = await probe.getByRole('link', { name: 'Ouvrir la page d’envoi' }).getAttribute('href');
    expect(url).toBeTruthy();
    const id = new URL(url!).hash.slice(1).split('.')[0];
    const phoneContext = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width:390, height:844 }, isMobile:true, hasTouch:true });
    const phone = await phoneContext.newPage();
    await phone.goto(url!);
    const bytes = Buffer.from('%PDF-1.7\n%Document fictif pour le test de transport\n');
    await phone.getByLabel('Fichier', { exact: true }).setInputFiles({ name:'essai.pdf', mimeType:'application/pdf', buffer:bytes });
    await phone.getByRole('button', { name:'Envoyer', exact:true }).click();
    await expect(phone.getByRole('status')).toContainText('Fichier envoyé');
    await expect(probe.getByRole('status')).toContainText('Le relais a été vidé');
    await expect(probe.getByText('essai.pdf', { exact: false })).toBeVisible();
    const downloadPromise = page.waitForEvent('download');
    await probe.getByRole('link', { name: 'Télécharger le fichier reçu' }).click();
    const download = await downloadPromise;
    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
    expect(Buffer.concat(chunks)).toEqual(bytes);
    const remaining = await request.get(relay + '/v1/sessions/' + id, { headers:{ Authorization: 'Bearer ' + secret }, ignoreHTTPSErrors: true });
    expect(remaining.status()).toBe(410);
    await probe.getByRole('button', { name:'Effacer le résultat' }).click();
    await expect(probe.getByRole('link', { name:'Télécharger le fichier reçu' })).toHaveCount(0);
    // The persistent inspector is enabled by the ordinary E2E configuration.
    expect(await page.evaluate(token => JSON.stringify(localStorage).includes(token), new URL(url!).hash.split('.')[1])).toBe(false);
    await phoneContext.close();
  });
});
