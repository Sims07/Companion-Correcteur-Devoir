import { useRef, useState } from 'react';

export function useSeriesPreparation(activeAssignmentId: string) {
  const [backgroundCopyLabel, setBackgroundCopyLabel] = useState('');
  const [seriesPickerVersion, setSeriesPickerVersion] = useState(0);
  const intakeAssignment = useRef(activeAssignmentId);
  intakeAssignment.current = activeAssignmentId;
  const [isPreparingSeriesCopies, setIsPreparingSeriesCopies] = useState(false);
  const [isStartingSeriesCorrections, setIsStartingSeriesCorrections] = useState(false);
  const [rotatingQueuedPage, setRotatingQueuedPage] = useState<string | null>(null);
  const isStartingSeriesCorrectionsRef = useRef(false);
  const [seriesGroupingMode, setSeriesGroupingMode] = useState<'each-file' | 'group-files'>('each-file');
  const [correctionSessionMode, setCorrectionSessionMode] = useState<'individual' | 'series'>('individual');
  const [backgroundCopyDetectTeacherAnnotations, setBackgroundCopyDetectTeacherAnnotations] = useState(false);
  const [autoBackgroundCorrection, setAutoBackgroundCorrection] = useState(() => { try { return window.localStorage.getItem('companion-correcteur:auto-background-correction:v1') !== 'false'; } catch { return true; } });
  return {
    backgroundCopyLabel, setBackgroundCopyLabel, seriesPickerVersion, setSeriesPickerVersion,
    intakeAssignment, isPreparingSeriesCopies, setIsPreparingSeriesCopies,
    isStartingSeriesCorrections, setIsStartingSeriesCorrections, rotatingQueuedPage,
    setRotatingQueuedPage, isStartingSeriesCorrectionsRef, seriesGroupingMode,
    setSeriesGroupingMode, correctionSessionMode, setCorrectionSessionMode,
    backgroundCopyDetectTeacherAnnotations, setBackgroundCopyDetectTeacherAnnotations,
    autoBackgroundCorrection, setAutoBackgroundCorrection,
  };
}
