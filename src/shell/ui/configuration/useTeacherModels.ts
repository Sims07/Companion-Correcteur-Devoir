import { useTeacherAiConfiguration } from '../useTeacherAiConfiguration.ts';
import { useMemo } from 'react';
import { correctionWorkload } from '../../../correction/domain/scientificRubricRouting.ts';
import { readAiModelConfiguration } from './modelPreferences.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function useTeacherModels({ services, teacherWorkspace }: Pick<WorkspaceBindings, 'services' | 'teacherWorkspace'>) {
  const { publishedExecutionProfiles, service, operationalStorage } = services;
  const { teacherRubric, isScientificDiagramAssignment } = teacherWorkspace;

  const publishedProfileReader = useMemo(() => {
    if (!publishedExecutionProfiles) return undefined;
    if (publishedExecutionProfiles.readUsable) return publishedExecutionProfiles.readUsable.bind(publishedExecutionProfiles);
    return async (revision: string) => {
      const profile = await publishedExecutionProfiles.read(revision);
      return profile ? { revision, profile } : undefined;
    };
  }, [publishedExecutionProfiles]);
  const publishedMethodReader = useMemo(() => publishedExecutionProfiles?.methods?.bind(publishedExecutionProfiles), [publishedExecutionProfiles]);
  const publishedProfileSubscription = useMemo(() => publishedExecutionProfiles?.subscribe?.bind(publishedExecutionProfiles), [publishedExecutionProfiles]);
  const {
    operationalConfiguration, teacherExecution, teacherSettings, teacherDiagramSettings, teacherConnection,
    teacherGenerationModel, teacherVisionModel, teacherRunSettings, teacherConfigurationIssue,
    teacherConnectionFeedback, teacherSettingsMessage, adoptingTeacherProfile, updateOperationalConfiguration,
    testTeacherConnection, cancelTeacherConnection, adoptTeacherProfile, methodCards, switchToStandard, restorePrevious, catalogueIssue,
  } = useTeacherAiConfiguration(service, correctionWorkload(teacherRubric, isScientificDiagramAssignment),
    readAiModelConfiguration, operationalStorage, publishedMethodReader, publishedProfileReader, publishedProfileSubscription);

  return {
    teacherRunSettings, teacherDiagramSettings, teacherSettings, teacherConnection, teacherVisionModel,
    teacherGenerationModel, teacherConfigurationIssue, teacherExecution, operationalConfiguration, methodCards,
    catalogueIssue, teacherConnectionFeedback, adoptingTeacherProfile, teacherSettingsMessage,
    updateOperationalConfiguration, testTeacherConnection, cancelTeacherConnection, adoptTeacherProfile,
    switchToStandard, restorePrevious,
  };
}
