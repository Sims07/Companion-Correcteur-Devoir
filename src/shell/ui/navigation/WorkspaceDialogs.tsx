import { DesignSystemSelect } from '../../../shared/ui/components/DesignSystemSelect.tsx';
import type { DiagnosticStrategy } from '../../../correction/ports/aiProvider.ts';
import { AiConfigurationFields } from '../../../shared/ui/components/AiConfigurationFields.tsx';
import { observedConfiguration } from '../../../shared/ui/components/aiConfigurationPresentation.ts';
import { AiProfileManager } from '../../../shared/ui/components/AiProfileManager.tsx';
import { EvaluationProfilesDialog } from '../../../evaluation/ui/components/EvaluationProfilesDialog.tsx';
import { useScanBatchState } from '../scan/PhoneCopyImport.tsx';
import { isScanBusy } from '../scan/scanBatchTask.ts';
import { WorkspaceSettings } from '../WorkspaceSettings.tsx';
import { Button, Dialog, StatusNotice } from '../../../shared/ui/design-system/index.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function WorkspaceDialogs({
  workspaceRoute, browserNavigation, notebookControls, teacherWorkspace, modelSettings, services,
  teacherModels, evaluationWorkspace, correctionProgress, modelProfiles, connectionForm, profileEditor,
  assignmentLifecycle, queueViewer, operationStop,
}: Pick<WorkspaceBindings,
  'workspaceRoute' | 'browserNavigation' | 'notebookControls' | 'teacherWorkspace' | 'modelSettings' | 'services' |
  'teacherModels' | 'evaluationWorkspace' | 'correctionProgress' | 'modelProfiles' | 'connectionForm' |
  'profileEditor' | 'assignmentLifecycle' | 'queueViewer' | 'operationStop'
>) {
  const {
    showWorkspaceSettings, workspacePreferences, setShowWorkspaceSettings, interfaceMode,
  } = workspaceRoute;
  const { updateWorkspacePreferences } = browserNavigation;
  const { compactNotebook } = notebookControls;
  const { setShowAiSettings, pendingRemoval, setPendingRemoval } = teacherWorkspace;
  const {
    managingEvaluationProfiles, aiModelProfiles, setManagingEvaluationProfiles, setAiModelProfileName,
    setManagingAiProfiles, selectedAiModelProfileId, setSelectedAiModelProfileId, aiModelProfileName,
    diagnosticStrategy, setDiagnosticStrategy, availableModels, secondAnalysisModel, setSecondAnalysisModel,
    arbitratorModel, setArbitratorModel, aiModelProfileMessage, aiModelProfileTone, managingAiProfiles,
    pendingAiProfileRemoval, setPendingAiProfileRemoval,
  } = modelSettings;
  const { radarPromotions, publishedExecutionProfiles } = services;
  const { adoptTeacherProfile, teacherGenerationModel } = teacherModels;
  const {
    selectedEvaluationProfileIds, pilotBusy, radarAutoBusy, setSelectedEvaluationProfileIds,
    setEvaluationEditorOpen, evaluationEditorOpen, evaluationJourney, evaluationWorkspaceStep,
    modelEvaluationResults,
  } = evaluationWorkspace;
  const { busy } = correctionProgress;
  const scanBusy = isScanBusy(useScanBatchState());
  const {
    createNewAiModelProfile, applyAiModelProfile, copyTeacherConnectionToLaboratory, saveAiModelProfile,
    deleteAiModelProfiles, deleteAiModelProfile,
  } = modelProfiles;
  const { connectingAi } = connectionForm;
  const { aiConfigurationFieldsProps, selectedAiProfile } = profileEditor;
  const { deleteAssignment } = assignmentLifecycle;
  const { removeSeriesCopy } = queueViewer;

  return <>
      {showWorkspaceSettings && <WorkspaceSettings preferences={workspacePreferences} importDisabled={busy || pilotBusy || radarAutoBusy || connectingAi || operationStop.hasRunningCorrections || scanBusy}
        onChange={updateWorkspacePreferences} onClose={() => setShowWorkspaceSettings(false)}
        onOpenAiSettings={compactNotebook ? () => { setShowWorkspaceSettings(false); setShowAiSettings(true); } : undefined} />}
      {interfaceMode === 'diagnostic' && managingEvaluationProfiles && <EvaluationProfilesDialog
        profiles={aiModelProfiles}
        promotions={radarPromotions}
        activatePromotion={publishedExecutionProfiles ? adoptTeacherProfile : undefined}
        selectedIds={selectedEvaluationProfileIds}
        busy={busy || pilotBusy || radarAutoBusy}
        onChange={setSelectedEvaluationProfileIds}
        onCreate={() => { setManagingEvaluationProfiles(false); createNewAiModelProfile(); setEvaluationEditorOpen(true); }}
        onEditCurrent={() => { setManagingEvaluationProfiles(false); setEvaluationEditorOpen(true); }}
        onEdit={(profile) => { setManagingEvaluationProfiles(false); setAiModelProfileName(profile.name); applyAiModelProfile(profile); setEvaluationEditorOpen(true); }}
        onManageDeletion={() => { setManagingEvaluationProfiles(false); setManagingAiProfiles(true); }}
        onClose={() => setManagingEvaluationProfiles(false)}
      />}
      {interfaceMode === 'diagnostic' && evaluationEditorOpen && <Dialog
        title="Créer ou modifier une configuration IA"
        subtitle="Modèles, fournisseur et options d’évaluation"
        size="wide"
        className="evaluation-config-dialog"
        onClose={() => setEvaluationEditorOpen(false)}
        actions={<Button variant="secondary" onClick={() => setEvaluationEditorOpen(false)}>Fermer</Button>}
      >
        <div className="evaluation-config-editor">

          <div className="evaluation-config-editor-heading"><div><h3>Paramètres du modèle</h3><p>Les réglages de cette configuration s’appliqueront aux prochains tests. Les copies restent sur le serveur sélectionné.</p></div><button type="button" className="secondary-button" disabled={busy} onClick={createNewAiModelProfile}>＋ Nouvelle configuration</button></div>
          {teacherGenerationModel && <Button variant="secondary" disabled={busy || pilotBusy || connectingAi}
            onClick={copyTeacherConnectionToLaboratory}>Reprendre la connexion et les modèles du professeur</Button>}
          <AiConfigurationFields prefix="evaluation" offerLaboratoryContext {...aiConfigurationFieldsProps}
            path={evaluationJourney === "diagrams" || evaluationWorkspaceStep === "experimental" ? "laboratory" : "evaluation"} criterionCount={evaluationJourney === "diagrams" ? 4 : undefined}
            observed={selectedAiProfile ? observedConfiguration(modelEvaluationResults.find(
              result => result.profileId === selectedAiProfile.id,
            )?.diagnosticRuns ?? []) : undefined} profileFields={<div className="evaluation-config-fields">
            <div className="evaluation-config-field"><label className="field-label" htmlFor="evaluation-profile-select">Charger un profil existant</label><DesignSystemSelect id="evaluation-profile-select" disabled={connectingAi} value={selectedAiModelProfileId} onChange={(event) => { const profile = aiModelProfiles.find((item) => item.id === event.target.value); if (profile) { setAiModelProfileName(profile.name); applyAiModelProfile(profile); } else { setSelectedAiModelProfileId(''); } }}><option value="">Nouvelle configuration / réglages courants</option>{aiModelProfiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name} · {profile.configuration.correctionMethod === 'visual-decision' ? 'vision + décisionnel direct' : profile.configuration.correctionMethod === 'decision' ? 'décisionnelle' : 'classique'}</option>)}</DesignSystemSelect></div>
            <div className="evaluation-config-field"><label className="field-label" htmlFor="evaluation-profile-name">Nom de la configuration</label><input id="evaluation-profile-name" value={aiModelProfileName} onChange={(event) => setAiModelProfileName(event.target.value)} placeholder="Ex. Gemma rapide, Qwen raisonnement…" /></div>
          </div>} expertFields={<div className="evaluation-config-fields">
            <div className="evaluation-config-field"><label className="field-label" htmlFor="evaluation-strategy">Stratégie d’analyse</label><DesignSystemSelect id="evaluation-strategy" value={diagnosticStrategy} onChange={(event) => setDiagnosticStrategy(event.target.value as DiagnosticStrategy)}><option value="single">Un modèle d’analyse</option><option value="compare">Comparer deux avis</option><option value="arbitrate">Deux avis + arbitre</option></DesignSystemSelect></div>
            {diagnosticStrategy !== 'single' && <div className="evaluation-config-field"><label className="field-label" htmlFor="evaluation-second-model">Second modèle d’analyse</label>{availableModels.length ? <DesignSystemSelect id="evaluation-second-model" value={secondAnalysisModel} onChange={(event) => setSecondAnalysisModel(event.target.value)}><option value="">Choisir un modèle</option>{availableModels.map((model) => <option key={model} value={model}>{model}</option>)}</DesignSystemSelect> : <input id="evaluation-second-model" value={secondAnalysisModel} onChange={(event) => setSecondAnalysisModel(event.target.value)} placeholder="Nom du second modèle" />}</div>}
            {diagnosticStrategy === 'arbitrate' && <div className="evaluation-config-field"><label className="field-label" htmlFor="evaluation-arbitrator-model">Modèle arbitre</label>{availableModels.length ? <DesignSystemSelect id="evaluation-arbitrator-model" value={arbitratorModel} onChange={(event) => setArbitratorModel(event.target.value)}><option value="">Choisir un arbitre</option>{availableModels.map((model) => <option key={model} value={model}>{model}</option>)}</DesignSystemSelect> : <input id="evaluation-arbitrator-model" value={arbitratorModel} onChange={(event) => setArbitratorModel(event.target.value)} placeholder="Nom du modèle arbitre" />}</div>}
          </div>} />
          <div className="evaluation-config-actions"><Button variant="primary" disabled={busy || pilotBusy} onClick={saveAiModelProfile}>Enregistrer la configuration</Button></div>
          {aiModelProfileMessage && <StatusNotice tone={aiModelProfileTone}>{aiModelProfileMessage}</StatusNotice>}
        </div>
      </Dialog>}
      {managingAiProfiles && <AiProfileManager
        profiles={aiModelProfiles}
        activeProfileId={selectedAiModelProfileId}
        selectedEvaluationProfileIds={selectedEvaluationProfileIds}
        busy={busy || pilotBusy}
        onDelete={deleteAiModelProfiles}
        onClose={() => setManagingAiProfiles(false)}
      />}
      {pendingAiProfileRemoval && <Dialog
        title="Supprimer cette configuration IA ?"
        subtitle={pendingAiProfileRemoval.name}
        onClose={() => setPendingAiProfileRemoval(null)}
        actions={<>
          <Button variant="secondary" onClick={() => setPendingAiProfileRemoval(null)}>Annuler</Button>
          <Button variant="danger" onClick={() => deleteAiModelProfile(pendingAiProfileRemoval)}>Supprimer la configuration</Button>
        </>}
      >
        <p>Ce profil ne sera plus proposé pour la correction ni pour les évaluations. Les réglages chargés, les copies et l’historique des évaluations ne seront pas supprimés.</p>
      </Dialog>}
      {pendingRemoval && <Dialog
        title={pendingRemoval.kind === 'assignment' ? 'Supprimer ce devoir ?' : 'Retirer cette copie ?'}
        subtitle={pendingRemoval.kind === 'assignment' ? pendingRemoval.profile.title.trim() || 'Devoir sans titre' : pendingRemoval.job.label}
        onClose={() => setPendingRemoval(null)}
        actions={<>
          <Button variant="secondary" onClick={() => setPendingRemoval(null)}>Annuler</Button>
          <Button variant="danger" onClick={() => {
            const target = pendingRemoval;
            setPendingRemoval(null);
            if (target?.kind === 'assignment') deleteAssignment(target.profile);
            else if (target?.kind === 'copy') void removeSeriesCopy(target.job);
          }}>{pendingRemoval.kind === 'assignment' ? 'Supprimer le devoir' : 'Retirer la copie'}</Button>
        </>}
      >
        {pendingRemoval.kind === 'assignment'
          ? <p>Ce devoir sera retiré de votre liste. Les corrections déjà archivées seront conservées. Les points du Carnet vocal de ce devoir seront supprimés.</p>
          : <p>Cette copie et ses {pendingRemoval.job.images.length} page(s) seront retirées du devoir. Les données locales associées à cette copie seront supprimées.</p>}
      </Dialog>}
  </>;
}
