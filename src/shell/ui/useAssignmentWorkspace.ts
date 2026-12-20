import type { AssessmentType } from '../../correction/domain/gradebook.ts';
import { useState } from 'react';
import type { Rubric } from '../../correction/domain/rubric.ts';
import type { TeacherAnnotationInkColor } from '../../correction/domain/teacherAnnotationColor.ts';
import type { AssignmentKind } from '../../correction/domain/assignmentKind.ts';
import { parseBrowserPage } from '../domain/browserNavigation.ts';

export const initialRubric: Rubric = {
  title: 'Barème de biologie — exemple',
  criteria: [
    { id: 'knowledge', title: 'Connaissances scientifiques', description: 'Exactitude des notions et du vocabulaire.', maxPoints: 8 },
    { id: 'reasoning', title: 'Raisonnement', description: 'Qualité de l’argumentation et des liens logiques.', maxPoints: 7 },
    { id: 'clarity', title: 'Clarté de la réponse', description: 'Structure et lisibilité de la réponse.', maxPoints: 5 },
  ],
};

export const defaultQuestion = 'Évaluez la réponse manuscrite à la question de biologie. Justifiez chaque attribution de points à partir des éléments visibles de la copie.';

export type AssignmentProfile = {
  id: string;
  title: string;
  description?: string;
  educationLevel?: string;
  classLabel?: string;
  assessmentDate?: string;
  assessmentType?: AssessmentType;
  simpleRubric?: boolean;
  rubric: Rubric;
  question: string;
  correctionMode: 'integrated' | 'separate';
  hasScientificDiagrams?: boolean;
  kind?: AssignmentKind;
  annotationInkColor?: TeacherAnnotationInkColor;
};

export const assignmentProfilesKey = 'companion-correcteur:assignments:v1';
export const activeAssignmentKey = 'companion-correcteur:active-assignment:v1';

// Blank workspace state, never a stored assignment. Keep the legacy seed only for an uninitialized library.
export const noAssignment: AssignmentProfile = {
  id: '', title: '', rubric: { title: '', criteria: [] }, question: defaultQuestion, correctionMode: 'integrated',
};

function readActiveAssignmentProfile(profiles: AssignmentProfile[]): AssignmentProfile {
  // A deep link is authoritative for the selected devoir, without changing
  // the stored default when the user visits the home or another workspace.
  const page = parseBrowserPage(window.location.hash);
  if (page?.kind === 'teacher') {
    const linked = profiles.find((profile) => profile.id === page.assignmentId);
    if (linked) return linked;
  }
  try {
    const savedId = window.localStorage.getItem(activeAssignmentKey);
    const savedProfile = profiles.find((profile) => profile.id === savedId);
    if (savedProfile) return savedProfile;
  } catch { /* Use the first available assignment if local storage is unavailable. */ }
  return profiles[0] ?? noAssignment;
}

function readAssignmentProfiles(): AssignmentProfile[] {
  try {
    const saved = window.localStorage.getItem(assignmentProfilesKey);
    if (saved) {
      const parsed: unknown = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const valid = parsed.filter((item): item is AssignmentProfile =>
          typeof item?.id === 'string' && typeof item?.title === 'string' &&
          typeof item?.question === 'string' &&
          (item?.correctionMode === 'integrated' || item?.correctionMode === 'separate') &&
          typeof item?.rubric?.title === 'string' && Array.isArray(item?.rubric?.criteria)
        );
        if (valid.length || parsed.length === 0) return valid;
      }
    }
  } catch { /* Fall back to the single-devoir preference from earlier versions. */ }
  return [{
    id: 'assignment-default',
    title: readAssignmentTitle(),
    rubric: initialRubric,
    question: defaultQuestion,
    correctionMode: 'integrated',
  }];
}
export const assignmentTitleKey = 'companion-correcteur:assignment-title:v1';
function readAssignmentTitle(): string {
  try { return window.localStorage.getItem(assignmentTitleKey) || 'Devoir de biologie'; }
  catch { return 'Devoir de biologie'; }
}

export function useAssignmentWorkspace() {
  const [assignmentProfiles, setAssignmentProfiles] = useState<AssignmentProfile[]>(readAssignmentProfiles);
  const [initial] = useState(() => readActiveAssignmentProfile(assignmentProfiles));
  const [activeAssignmentId, setActiveAssignmentId] = useState(() => initial.id);
  const [simpleRubric, setSimpleRubric] = useState(() => initial.simpleRubric === true);
  const [assignmentKind, setAssignmentKind] = useState<AssignmentKind>(() => initial.kind ?? 'standard');
  const isScientificDiagramAssignment = assignmentKind === 'scientific-diagram';
  const [showAssignmentsHome, setShowAssignmentsHome] = useState(
    () => !activeAssignmentId || parseBrowserPage(window.location.hash)?.kind !== 'teacher');
  const [assignmentTitle, setAssignmentTitle] = useState(() => initial.title);
  const [assignmentDescription, setAssignmentDescription] = useState(() => initial.description ?? '');
  const [educationLevel, setEducationLevel] = useState(() => initial.educationLevel ?? '');
  const [classLabel, setClassLabel] = useState(() => initial.classLabel ?? '');
  const [assessmentType, setAssessmentType] = useState(() => initial.assessmentType);
  const [assessmentDate, setAssessmentDate] = useState(() => initial.assessmentDate ?? '');
  return {
    initialAssignment: initial, assignmentProfiles, setAssignmentProfiles, activeAssignmentId, setActiveAssignmentId,
    simpleRubric, setSimpleRubric, assignmentKind, setAssignmentKind,
    isScientificDiagramAssignment, showAssignmentsHome, setShowAssignmentsHome, assignmentTitle,
    setAssignmentTitle, assignmentDescription, setAssignmentDescription, educationLevel,
    setEducationLevel, classLabel, setClassLabel, assessmentType, setAssessmentType,
    assessmentDate, setAssessmentDate,
  };
}
