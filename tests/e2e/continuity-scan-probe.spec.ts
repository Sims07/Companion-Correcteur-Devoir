import { expect, test } from '@playwright/test';
import { jsPDF } from 'jspdf';
import { openActiveAssignment } from './helpers/teacher-workspace.ts';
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

test('native shell import creates a multipage copy and persists it without AI, including WebKit without recent Map methods', async ({ page }) => {
  await page.addInitScript(() => {
    // The MacBook Pro WKWebView has not implemented these recent built-ins.
    for (const method of ['getOrInsert', 'getOrInsertComputed']) {
      Reflect.deleteProperty(Map.prototype, method);
      Reflect.deleteProperty(WeakMap.prototype, method);
    }
    const native = window as unknown as { webkit: unknown; scanRequests: Array<{ action: string; requestId: string }> };
    native.scanRequests = [];
    Object.defineProperty(native, 'webkit', {configurable: true, value: {
      messageHandlers: { compagnonScanV1: { postMessage: (request: { action: string; requestId: string }) => native.scanRequests.push(request) } }
    }});
  });
  await page.goto('/');
  await openActiveAssignment(page);
  await page.getByRole('tab', { name: 'Copies', exact: true }).click();
  await page.locator('.copy-overview-heading').getByRole('button', { name: /Ajouter des copies/ }).click();
  const panel = page.locator('#teacher-copy-intake');
  const scan = panel.getByRole('button', { name: 'Scanner depuis l’iPhone' });
  await scan.click();
  await expect(scan).toBeDisabled();
  await expect(panel.getByRole('button', { name: 'Importer depuis mon téléphone' })).toBeDisabled();
  await panel.getByRole('button', { name: 'Annuler', exact:true }).click();
  await expect(scan).toBeEnabled();
  await scan.click();
  const pdf = new jsPDF(); pdf.text('Page 1',15,20); pdf.addPage(); pdf.text('Page 2',15,20);
  const bytes = Buffer.from(pdf.output('arraybuffer'));
  await page.evaluate(async (encoded) => {
    const native = window as unknown as {
      scanRequests: Array<{action:string;requestId:string}>;
      compagnonNativeScanV1: {
        begin(meta: {requestId:string;size:number;pages:number;sha256:string}):boolean;
        push(id:string,index:number,encoded:string):boolean;
        finish(id:string):Promise<unknown>;
      };
    };
    const requestId = native.scanRequests.filter(item => item.action === 'prepare').at(-1)!.requestId;
    const data = Uint8Array.from(atob(encoded), c=>c.charCodeAt(0));
    const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), n=>n.toString(16).padStart(2,'0')).join('');
    native.compagnonNativeScanV1.begin({requestId, size:data.length, pages:2, sha256});
    native.compagnonNativeScanV1.push(requestId,0,encoded);
    await native.compagnonNativeScanV1.finish(requestId);
  }, bytes.toString('base64'));
  const cards = page.locator('.copy-overview-grid .correction-series-card');
  await expect(cards).toHaveCount(1, {timeout:30000});
  await expect(cards.first()).toContainText('2 pages');
  const previews = page.locator('.teacher-copy-pages-details');
  await previews.evaluate((details: HTMLDetailsElement) => { details.open = true; });
  await previews.getByRole('button', { name: /Agrandir la page 1 de/ }).click();
  const viewer = page.getByRole('dialog', { name: 'Visualiseur de la page 1' });
  await expect(viewer.getByRole('button', { name: 'Fermer le visualiseur' })).toBeInViewport();
  await expect(viewer.getByRole('button', { name: 'Page suivante' })).toBeInViewport();
  expect((await viewer.boundingBox())!.height).toBeGreaterThan(200);
  await viewer.getByRole('button', { name: 'Fermer le visualiseur' }).click();
  await expect(viewer).toHaveCount(0);
  await page.reload();
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('2 pages');
});
