import { useState } from 'react';
import type { ScientificDiagramAnalysis } from '../../../correction/domain/scientificDiagram.ts';
import type { ScientificPageClassification } from '../../../correction/domain/scientificPageClassification.ts';
import type { ImageInput } from '../../../correction/ports/aiProvider.ts';
import { useLaboratoryInput } from '../laboratory/useLaboratoryInput.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function useCopyPages({ workspaceRoute, teacherWorkspace }: Pick<WorkspaceBindings, 'workspaceRoute' | 'teacherWorkspace'>) {
  const { inLaboratory } = workspaceRoute;
  const { initialAssignment } = teacherWorkspace;

  const [correctionMode, setCorrectionMode] = useLaboratoryInput<'integrated' | 'separate'>(inLaboratory, () => initialAssignment.correctionMode, 'integrated');
  const [hasScientificDiagrams, setHasScientificDiagrams] = useLaboratoryInput(inLaboratory, () => initialAssignment.hasScientificDiagrams ?? false, false);
  const [scientificDiagramAnalysis, setScientificDiagramAnalysis] = useLaboratoryInput<ScientificDiagramAnalysis | null>(inLaboratory, null, null);
  const [pageClassifications, setPageClassifications] = useLaboratoryInput<ScientificPageClassification[] | null>(inLaboratory, null, null);
  const [rotationSuggestions, setRotationSuggestions] = useLaboratoryInput<Record<number, { degrees: 90 | 180 | 270; preview: ImageInput }>>(inLaboratory, {}, {});
  const [autoRotateScientificDiagrams, setAutoRotateScientificDiagrams] = useState(() => { try { return window.localStorage.getItem('companion-correcteur:auto-rotate-diagrams:v1') === 'true'; } catch { return false; } });
  const [manualRotationAngles, setManualRotationAngles] = useLaboratoryInput<Record<number, number>>(inLaboratory, {}, {});
  const [scientificDiagramError, setScientificDiagramError] = useLaboratoryInput(inLaboratory, '', '');
  const [subjectImages, setSubjectImages] = useLaboratoryInput<ImageInput[]>(inLaboratory, [], []);
  const [subjectTranscription, setSubjectTranscription] = useLaboratoryInput<string | null>(inLaboratory, null, null);
  const [images, setImages, teacherImages] = useLaboratoryInput<ImageInput[]>(inLaboratory, [], []);
  const [copyViewerPage, setCopyViewerPage] = useState<number | null>(null);
  const [queuedViewer, setQueuedViewer] = useState<{ jobId: string; pageIndex: number } | null>(null);
  const [originalImages, setOriginalImages] = useLaboratoryInput<ImageInput[]>(inLaboratory, [], []);
  const [transcription, setTranscription] = useLaboratoryInput<string | null>(inLaboratory, null, null);

  return {
    images, correctionMode, subjectImages, subjectTranscription, setTranscription, queuedViewer,
    setQueuedViewer, setCopyViewerPage, teacherImages, originalImages, transcription,
    scientificDiagramAnalysis, pageClassifications, manualRotationAngles, setImages, setOriginalImages,
    setSubjectImages, setSubjectTranscription, setScientificDiagramAnalysis, setPageClassifications,
    setManualRotationAngles, hasScientificDiagrams, setRotationSuggestions, setScientificDiagramError,
    autoRotateScientificDiagrams, setCorrectionMode, setHasScientificDiagrams, setAutoRotateScientificDiagrams,
    rotationSuggestions, scientificDiagramError, copyViewerPage,
  };
}
