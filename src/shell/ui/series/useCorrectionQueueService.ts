import { useMemo } from 'react';
import type { BackgroundCorrectionService } from '../../../correction/application/backgroundCorrectionService.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function useCorrectionQueueService({ services }: Pick<WorkspaceBindings, 'services'>) {
  const { backgroundCorrectionService } = services;

  const backgroundService = useMemo<BackgroundCorrectionService>(() => backgroundCorrectionService ?? {
    enqueue: async () => undefined,
    updateImages: async () => undefined,
    listJobs: async () => [],
    listJobSummaries: async () => [],
    prewarm: async () => undefined,
    pauseAndWait: async (_modelToKeepWarm?: string) => undefined,
    stopAndWait: async () => undefined,
    resume: () => undefined,
    processPending: async () => undefined,
    subscribe: () => () => undefined,
    subscribeSummaries: () => () => undefined,
    markForReview: async () => undefined,
    renameJob: async () => undefined,
    saveReviewDraft: async () => undefined,
    markCompleted: async () => undefined,
    remove: async () => undefined,
    retry: async () => undefined,
    retryDiagramCriterion: async () => undefined,
    setAutomatic: async () => undefined,
  }, [backgroundCorrectionService]);

  return {
    backgroundService,
  };
}
