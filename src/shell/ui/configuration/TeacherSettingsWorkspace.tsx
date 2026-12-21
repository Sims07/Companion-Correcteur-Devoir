import { VoiceDictationSettingsPanel } from '../../../correction/ui/VoiceDictationSettings.tsx';
import { TeacherAiSettings } from '../TeacherAiSettings.tsx';
import { Button } from '../../../shared/ui/design-system/index.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function TeacherSettingsWorkspace({ teacherWorkspace, currentPage, teacherModels, services, gradebook }: Pick<WorkspaceBindings,
  'teacherWorkspace' | 'currentPage' | 'teacherModels' | 'services' | 'gradebook'
>) {
  const { showAiSettings, setShowAiSettings, setVoiceDictationSettings } = teacherWorkspace;
  const { showingAssignmentLanding } = currentPage;
  const {
    methodCards, catalogueIssue, operationalConfiguration, teacherConnectionFeedback, adoptingTeacherProfile,
    teacherSettingsMessage, teacherConfigurationIssue, updateOperationalConfiguration, testTeacherConnection,
    cancelTeacherConnection, adoptTeacherProfile, switchToStandard, restorePrevious,
  } = teacherModels;
  const { publishedExecutionProfiles, voiceNotebook } = services;
  const { voiceDictationSettings } = gradebook;

  return <>
      <div hidden={!showAiSettings}><section id="teacher-ai-settings-panel" className="global-ai-settings" aria-labelledby="teacher-model-title">
        <header>
          {!showingAssignmentLanding && <Button variant="secondary" onClick={() => setShowAiSettings(false)}><span aria-hidden="true">←</span> Retour à mon travail</Button>}
          <h2 id="teacher-model-title">Réglages de l’intelligence artificielle</h2>
          <p>Configurez les modèles d’intelligence artificielle utilisés pour corriger vos devoirs. Ces réglages s’appliquent à l’ensemble de vos devoirs.</p>
        </header>
        {showAiSettings && <TeacherAiSettings methods={methodCards} catalogueIssue={catalogueIssue} configuration={operationalConfiguration} feedback={teacherConnectionFeedback}
          disabled={adoptingTeacherProfile} adopting={adoptingTeacherProfile} issue={teacherSettingsMessage || teacherConfigurationIssue}
          onChange={updateOperationalConfiguration}
          onTest={(id, connection) => { void testTeacherConnection(id, connection); }} onCancel={cancelTeacherConnection}
          onAdopt={publishedExecutionProfiles ? (revision, category) => { void adoptTeacherProfile(revision, category); } : undefined}
          onStandard={switchToStandard} onRollback={restorePrevious} />}
        {voiceNotebook && <VoiceDictationSettingsPanel voice={voiceNotebook} settings={voiceDictationSettings}
          onChange={setVoiceDictationSettings} />}
        <div className="global-ai-settings-footer"><span>Les modifications sont enregistrées automatiquement sur cet appareil.</span><Button onClick={() => setShowAiSettings(false)}>Terminé</Button></div>
      </section></div>
  </>;
}
