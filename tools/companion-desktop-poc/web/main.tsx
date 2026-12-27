import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PDFAssembler, sha256, type BridgeReport, type PDFMetadata, type ReceivedPDF } from './bridge';
import { deleteSample, loadSample, saveSample } from './storage';
import '../../../src/shared/ui/design-system/tokens.css';
import '../../../src/shared/ui/design-system/controls.css';
import './poc.css';

declare global {
  interface Window {
    webkit?: { messageHandlers?: { compagnonPOC?: { postMessage: (message: string) => void } } };
    compagnonPOC: {
      begin: (meta: PDFMetadata) => boolean;
      push: (id: string, index: number, encoded: string) => boolean;
      finish: (id: string) => Promise<BridgeReport>;
      notice: (message: string) => void;
      abort: () => void;
      reportRestored: () => Promise<BridgeReport | null>;
    };
  }
}
let current: ReceivedPDF | undefined;
let message = 'Prêt à recevoir une copie fictive.';
let storage = 'Non testé';
let receiving = false;
let restored = false;
const subscribers = new Set<() => void>();
const assembler = new PDFAssembler();
function update() { for (const listener of subscribers) listener(); }
function native(action: 'ready' | 'prepareScan' | 'preview' | 'clear') {
  window.webkit?.messageHandlers?.compagnonPOC?.postMessage(action);
}

window.compagnonPOC = {
  begin(meta) {
    assembler.begin(meta);
    receiving = true;
    restored = false;
    message = 'Réception du PDF…';
    update();
    return true;
  },
  push(id, index, encoded) {
    assembler.push(id, index, encoded);
    return true;
  },
  async finish(id) {
    try {
      const pdf = await assembler.finish(id);
      current = pdf;
      message = 'PDF reçu, intégrité SHA-256 vérifiée.';
      // Isolated pilot only. Persist a single test document, never production copies.
      try {
        await saveSample(pdf);
        const retrieved = await loadSample();
        if (!retrieved || retrieved.sha256 !== pdf.sha256 || await sha256(await retrieved.file.arrayBuffer()) !== pdf.sha256) {
          throw new Error('Relecture différente.');
        }
        storage = 'Écriture et relecture IndexedDB vérifiées';
      } catch {
        storage = 'IndexedDB indisponible';
      }
      return { id: pdf.id, size: pdf.size, pages: pdf.pages, sha256: pdf.sha256, storage };
    } catch (error) {
      message = error instanceof Error ? error.message : 'Transfert invalide.';
      throw error;
    } finally { receiving = false; update(); }
  },
  notice(text) { message = text; update(); },
  abort() { assembler.clear(); receiving = false; update(); },
  async reportRestored() {
    if (!restored || !current) return null;
    const digest = await sha256(await current.file.arrayBuffer());
    if (digest !== current.sha256 || current.file.size !== current.size) return null;
    return { id: current.id, pages: current.pages, size: current.size, sha256: digest, storage };
  }
};

async function restoreSample() {
  try {
    const fromDisk = await loadSample();
    if (fromDisk && fromDisk.file instanceof Blob && await sha256(await fromDisk.file.arrayBuffer()) === fromDisk.sha256) {
      current = fromDisk;
      restored = true;
      storage = 'Copie retrouvée dans IndexedDB';
    } else {
      storage = 'Base de recette prête';
    }
  } catch { storage = 'IndexedDB indisponible'; }
}
function App() {
  const [, render] = useState(0);
  useEffect(() => {
    const listener = () => render(n => n + 1);
    subscribers.add(listener);
    let active = true;
    void restoreSample().then(() => { if (active) { update(); native('ready'); } });
    return () => { active = false; subscribers.delete(listener); };
  }, []);
  const bridge = Boolean(window.webkit?.messageHandlers?.compagnonPOC);
  return <main className="poc-shell">
    <header className="poc-title"><span className="poc-icon">✓</span><div><h1>Compagnon</h1><p>Recette macOS · scanner iPhone</p></div><span className="poc-pill">POC isolé</span></header>
    <section className="poc-card">
      <h2>Numériser une copie</h2>
      <p>Pour ce test, utilise une feuille fictive. Numérise deux pages sur l’iPhone dans une même session, puis touche Enregistrer.</p>
      <div className="poc-actions">
        <button className="ds-button ds-button--primary" disabled={!bridge || receiving} onClick={() => native('prepareScan')}>Préparer le scanner iPhone</button>
        <span className="poc-sub">Puis Fichier → Importer depuis l’iPhone → Scanner des documents.</span>
      </div>
      <div className="poc-state" role="status">{receiving ? '⏳ ' : ''}{message}</div>
    </section>
    <section className="poc-card">
      <div className="poc-row"><h2>Document reçu</h2>{current && <span className="poc-pill ok">{restored ? 'Restauré' : 'Intégrité confirmée'}</span>}</div>
      {current ? <>
        <div className="poc-stats">
          <div><strong>{current.pages}</strong><span>Pages</span></div>
          <div><strong>{(current.size / 1024).toFixed(1)}</strong><span>Kio</span></div>
          <div><strong>PDF</strong><span>Format</span></div>
        </div>
        <p className="poc-hash">SHA-256 : {current.sha256}</p>
        <div className="poc-actions"><button className="ds-button ds-button--secondary" disabled={!bridge || restored} onClick={() => native('preview')}>Aperçu natif du PDF</button>
        <button className="ds-button ds-button--quiet" onClick={async () => {
          try { await deleteSample(); native('clear'); current = undefined; restored = false; storage = 'Copie test effacée'; update(); }
          catch { message = 'Effacement du stockage impossible.'; update(); }
        }}>Effacer le test</button></div>
      </> : <p>Aucun PDF reçu.</p>}
    </section>
    <section className="poc-card poc-storage"><h2>Stockage local</h2><p role="status">{storage}</p><p className="poc-sub">Une base IndexedDB de recette distincte. Aucune connexion au carnet existant.</p></section>
  </main>;
}
createRoot(document.getElementById('root')!).render(<App />);
