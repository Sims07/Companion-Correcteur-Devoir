import { useState } from 'react';
import type { WorkspacePreferences } from '../domain/workspaceVisibility.ts';
import { ConfigurationToggle } from '../../shared/ui/components/ConfigurationToggle.tsx';
import { Dialog } from '../../shared/ui/design-system/components/Dialog.tsx';
import { BackupRestorePanel } from './BackupRestorePanel.tsx';

export function WorkspaceSettings({ preferences, onChange, onClose }: {
  preferences: WorkspacePreferences;
  onChange: (preferences: WorkspacePreferences) => boolean;
  onClose: () => void;
}) {
  const [saved, setSaved] = useState(true);
  function update(change: Partial<WorkspacePreferences>) {
    setSaved(onChange({ ...preferences, ...change }));
  }

  return <Dialog title="Paramètres généraux" onClose={onClose} size="wide">
    <div className="ai-config">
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
    <BackupRestorePanel idPrefix="general-backup-restore" />
  </Dialog>;
}
