/**
 * Addressable, privacy-conscious app destinations. Only local opaque IDs appear
 * in URLs; names, marks, questions, student data and AI credentials never do.
 * Hash routes work on GitHub Pages and in the installed offline PWA.
 */
export type EvaluationPageStep = 'dashboard' | 'campaigns' | 'configuration' | 'execution' | 'results' | 'history' | 'experimental' | 'profiles';
export type EvaluationJourney = 'custom' | 'diagrams' | 'biology';
export type DiagramLabView = 'protocols' | 'history' | 'radar';

export type BrowserPage =
  | { kind: 'assignments' }
  | { kind: 'ai-settings' }
  | { kind: 'teacher'; assignmentId: string; section: 'rubric' | 'copies' | 'add' | 'new-copy' | 'copy'; copyId?: string; notebook?: true }
  | { kind: 'evaluation'; step: EvaluationPageStep; journey: EvaluationJourney; view: DiagramLabView | 'biology-radar' }
  | { kind: 'observability'; view: 'observability' | 'debug' };

const notebookSuffix = '?carnet=1';

const validSteps: readonly string[] = ['dashboard', 'campaigns', 'configuration', 'execution', 'results', 'history', 'experimental', 'profiles'];
const validJourneys: readonly string[] = ['custom', 'diagrams', 'biology'];
const validViews: readonly string[] = ['protocols', 'history', 'radar', 'biology-radar'];

function fromSegment(value: string): string | null {
  try {
    const decoded = decodeURIComponent(value);
    return decoded && !/[\\/\\?#]/.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

export function parseBrowserPage(hash: string): BrowserPage | null {
  if (!hash.startsWith('#/')) return null;
  const notebook = hash.endsWith(notebookSuffix);
  const segments = (notebook ? hash.slice(2, -notebookSuffix.length) : hash.slice(2)).split('/');
  if (notebook && segments[0] !== 'devoir') return null;
  const frame = notebook ? { notebook: true as const } : {};
  if (segments.length === 1 && segments[0] === 'reglages-ia') return { kind: 'ai-settings' };
  if (segments.length === 1 && segments[0] === 'devoirs') return { kind: 'assignments' };
  if (segments[0] === 'devoir' && segments.length >= 3 && segments.length <= 4) {
    const assignmentId = fromSegment(segments[1]);
    if (!assignmentId) return null;
    if (segments[2] === 'bareme' && segments.length === 3) return { kind: 'teacher', assignmentId, section: 'rubric', ...frame };
    if (segments[2] === 'copies' && segments.length === 3) return { kind: 'teacher', assignmentId, section: 'copies', ...frame };
    if (segments[2] === 'ajouter' && segments.length === 3) return { kind: 'teacher', assignmentId, section: 'add', ...frame };
    if (segments[2] === 'nouvelle-copie' && segments.length === 3) return { kind: 'teacher', assignmentId, section: 'new-copy', ...frame };
    if (segments[2] === 'copie' && segments.length === 4) {
      const copyId = fromSegment(segments[3]);
      return copyId ? { kind: 'teacher', assignmentId, section: 'copy', copyId, ...frame } : null;
    }
  }
  if (segments[0] === 'evaluation') {
    if (segments.length === 2 && (segments[1] === 'dashboard' || segments[1] === 'campaigns')) {
      return { kind: 'evaluation', step: segments[1], journey: 'diagrams', view: 'protocols' };
    }
    if (segments.length === 4 && validJourneys.includes(segments[1]) && validSteps.includes(segments[2]) && validViews.includes(segments[3])) {
      return { kind: 'evaluation', journey: segments[1] as EvaluationJourney, step: segments[2] === 'profiles' ? 'dashboard' : segments[2] as EvaluationPageStep, view: segments[3] as DiagramLabView | 'biology-radar' };
    }
  }
  if (segments.length === 1 && segments[0] === 'suivi') return { kind: 'observability', view: 'observability' };
  if (segments.length === 1 && segments[0] === 'reseau') return { kind: 'observability', view: 'debug' };
  return null;
}

export function browserPageHash(page: BrowserPage): string {
  if (page.kind === 'ai-settings') return '#/reglages-ia';
  if (page.kind === 'assignments') return '#/devoirs';
  if (page.kind === 'observability') return page.view === 'debug' ? '#/reseau' : '#/suivi';
  if (page.kind === 'evaluation') {
    if (page.step === 'dashboard' || page.step === 'campaigns') return '#/evaluation/' + page.step;
    return '#/evaluation/' + page.journey + '/' + page.step + '/' + page.view;
  }
  const prefix = '#/devoir/' + encodeURIComponent(page.assignmentId);
  const path = page.section === 'rubric' ? '/bareme'
    : page.section === 'add' ? '/ajouter'
    : page.section === 'new-copy' ? '/nouvelle-copie'
    : page.section === 'copy' && page.copyId ? '/copie/' + encodeURIComponent(page.copyId) : '/copies';
  return prefix + path + (page.notebook ? notebookSuffix : '');
}

export function appBrowserPage(state: {
  interfaceMode: 'teacher' | 'diagnostic' | 'observability' | 'debug';
  showAssignmentsHome: boolean;
  activeAssignmentId: string;
  teacherStep: 'details' | 'rubric' | 'overview' | 'copy' | 'progress' | 'review';
  showCopyIntake: boolean;
  currentCopyId: string | null;
  notebook?: boolean;
  evaluationWorkspaceStep: EvaluationPageStep;
  evaluationJourney: EvaluationJourney;
  diagramLabView: DiagramLabView;
  biologyRadarOpen: boolean;
}): BrowserPage {
  if (state.interfaceMode === 'debug' || state.interfaceMode === 'observability')
    return { kind: 'observability', view: state.interfaceMode };
  if (state.interfaceMode === 'diagnostic')
    return { kind: 'evaluation', step: state.evaluationWorkspaceStep, journey: state.evaluationJourney,
      view: state.evaluationJourney === 'biology' && state.biologyRadarOpen ? 'biology-radar' : state.diagramLabView };
  if (state.showAssignmentsHome) return { kind: 'assignments' };
  const section: 'rubric' | 'copies' | 'add' | 'new-copy' | 'copy' =
    state.teacherStep === 'rubric' || state.teacherStep === 'details' ? 'rubric'
    : state.teacherStep === 'overview' ? (state.showCopyIntake ? 'add' : 'copies')
    : state.currentCopyId ? 'copy' : state.teacherStep === 'review' ? 'copies' : 'new-copy';
  return { kind: 'teacher', assignmentId: state.activeAssignmentId, section,
    ...(state.notebook ? { notebook: true } : {}),
    ...(section === 'copy' && state.currentCopyId ? { copyId: state.currentCopyId } : {}) };
}
