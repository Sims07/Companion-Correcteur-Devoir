import { useState } from 'react';
import type { WorkspacePreferences } from '../domain/workspaceVisibility.ts';
import { ConfigurationToggle } from '../../shared/ui/components/ConfigurationToggle.tsx';
import { Button, Dialog } from '../../shared/ui/design-system/index.ts';
import { AppVersionBadge } from '../../shared/ui/components/AppVersionBadge.tsx';
import { useNetworkCaptureSettings } from './BrowserOperationsContext.tsx';
import { BackupRestorePanel } from './BackupRestorePanel.tsx';
import { ConfigurationTransferPanel } from './ConfigurationTransferPanel.tsx';

export function WorkspaceSettings({ preferences, onChange, onClose, onOpenAiSettings, importDisabled }: {
  preferences: WorkspacePreferences;
  onChange: (preferences: WorkspacePreferences) => boolean;
  onClose: () => void;
  onOpenAiSettings?: () => void;
  importDisabled?: boolean;
}) {
  const networkCapture = useNetworkCaptureSettings();
  const [saved, setSaved] = useState(true);
  const [captureEnabled, setCaptureEnabled] = useState(() => networkCapture?.isEnabled() ?? false);
  const [captureSaved, setCaptureSaved] = useState(true);
  function update(change: Partial<WorkspacePreferences>) {
    setSaved(onChange({ ...preferences, ...change }));
  }

  return <Dialog title="Paramètres généraux" onClose={onClose} size="wide">
    <div className="ai-config">
      {onOpenAiSettings && <section className="ai-config-section" aria-label="Intelligence artificielle">
        <Button variant="secondary" onClick={onOpenAiSettings}>Réglages IA</Button>
      </section>}
      {networkCapture && <section className="ai-config-section" aria-labelledby="network-capture-title">
        <h3 id="network-capture-title">Diagnostic réseau</h3>
        <ConfigurationToggle id="capture-network" label="Enregistrer les requêtes réseau" checked={captureEnabled}
          description="Désactivé par défaut. Activez-le avant de reproduire un problème. Sans ce réglage, les corrections et le suivi des copies continuent normalement."
          onChange={enabled => {
            setCaptureSaved(networkCapture.setEnabled(enabled));
            setCaptureEnabled(enabled);
          }} />
        {!captureSaved && <p role="alert">Le réglage est actif pour cette session seulement. Le stockage local est indisponible.</p>}
      </section>}
      <section className="ai-config-section" aria-labelledby="advanced-features-title">
        <h3 id="advanced-features-title">Fonctionnalités avancées</h3>
        <p className="hint" role="status">Mode actuel · {preferences.laboratory ? 'Laboratoire' : 'Professeur'}</p>
        <ConfigurationToggle id="laboratory-mode" label="Mode Laboratoire" checked={preferences.laboratory}
          description="Active les outils d’expérimentation, d’évaluation des modèles IA et de diagnostic permettant d’améliorer Companion Correcteur."
          onChange={laboratory => update({ laboratory })} />
        <p className="hint">Le mode Professeur réserve la navigation à la correction. Les tests en cours et leurs historiques sont conservés.</p>
        {preferences.laboratory && <>
          <ConfigurationToggle id="show-radar" label="Afficher le Radar" checked={preferences.radar}
            description="Affiche les radars de comparaison dans le Laboratoire." onChange={radar => update({ radar })} />
          <ConfigurationToggle id="show-observability" label="Afficher l’Observabilité" checked={preferences.observability}
            description="Affiche le suivi technique des corrections et l’inspecteur réseau." onChange={observability => update({ observability })} />
        </>}
        {!saved && <p role="alert">Le réglage est actif pour cette session. Le stockage local est indisponible.</p>}
      </section>
    </div>
    <ConfigurationTransferPanel importDisabled={importDisabled} />
    <BackupRestorePanel idPrefix="general-backup-restore" />
    {onOpenAiSettings && <section className="ai-config-section" aria-labelledby="app-about-title">
      <h3 id="app-about-title">À propos</h3>
      <AppVersionBadge inline />
    </section>}
  </Dialog>;
}
