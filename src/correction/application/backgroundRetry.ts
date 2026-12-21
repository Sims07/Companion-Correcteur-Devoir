import type { BackgroundCorrectionJob } from '../domain/backgroundCorrection.ts';
import { restoreCopyAnnotations } from '../domain/copyAnnotationFeature.ts';
import { directDiagramAssignmentIssue } from '../domain/directDiagramAssignment.ts';
import type { Rubric } from '../domain/rubric.ts';
import type { GradingModelSettings } from '../ports/aiProvider.ts';

export function directDiagramSettings(job: BackgroundCorrectionJob, settings: GradingModelSettings) {
  const visual = job.executionSnapshot?.diagram ?? settings.executionSnapshot?.diagram ?? settings;
  return { endpoint: visual.endpoint, analysisModel: visual.analysisModel ?? job.analysisModel,
    correctionMethod: visual.correctionMethod ?? job.correctionMethod ?? 'generative' };
}

export interface RetryOverrides {
  rubric: Rubric;
  question: string;
  deferStart?: boolean;
}

/** Pure transition. The queue retains ownership of persistence and scheduling. */
export function prepareBackgroundRetry(
  job: BackgroundCorrectionJob, settings: GradingModelSettings, activeLoop: boolean, now: string,
  gradingFlow?: BackgroundCorrectionJob['gradingFlow'], overrides?: RetryOverrides,
): BackgroundCorrectionJob | null {
  // A queued attempt can be refreshed before its first run, but never
  // overwrite a snapshot the worker may already have picked up.
  if (overrides && (job.status === 'processing' || (job.status === 'pending' && activeLoop))) {
    throw new Error('Arrêtez les corrections en cours avant de relancer cette copie avec le barème actuel.');
  }
  if (!['failed', 'needs-review', 'reviewing', 'ready'].includes(job.status) && !(overrides && job.status === 'pending')) {
    if (overrides?.deferStart) throw new Error('Cette copie ne peut plus être préparée pour une nouvelle correction.');
    return null;
  }
  if ((gradingFlow ?? job.gradingFlow) === 'scientific-diagram-direct') {
    const issue = directDiagramAssignmentIssue(overrides?.rubric ?? job.rubric, directDiagramSettings(job, settings));
    if (issue) throw new Error(issue);
  }
  return {
    ...job,
    // Migrate previously queued copies when their assignment now uses direct image grading.
    // Never infer this from scientific rubric items: ordinary assignments can mix text and diagrams.
    ...(gradingFlow ? { gradingFlow } : {}),
    ...(overrides ? { rubric: structuredClone(overrides.rubric), question: overrides.question, totalCriteria: overrides.rubric.criteria.length } : {}),
    ...(overrides?.deferStart ? { holdForTeacher: true } : {}),
    transcription: null,
    transcriptionPageNumbers: undefined,
    subjectTranscription: undefined,
    scientificPageClassifications: undefined,
    scientificDiagramAnalysis: null,
    studentIdentity: null,
    partialCriteria: [],
    retryDiagramCriterionId: undefined,
    completedPages: 0,
    completedCriteria: 0,
    proposal: null,
    // Old teacher decisions and suggestions must not mask the fresh result.
    reviewDraft: undefined,
    teacherQuestionsDraft: undefined,
    copyAnnotations: restoreCopyAnnotations(job.copyAnnotations, job.reviewDraft ?? [])
      .filter((annotation) => annotation.status === 'accepted' && !annotation.criterionId),
    status: 'pending',
    phase: 'preparation',
    activeCriterionId: null,
    error: null,
    updatedAt: now,
  };
}
