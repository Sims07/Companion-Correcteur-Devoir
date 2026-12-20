import { useEffect, useMemo, useRef, useState } from 'react';
import type { ImageInput } from '../../correction/ports/aiProvider.ts';
import type { RadarMissingTestRequest } from '../../evaluation/domain/diagramLabRadarLaunch.ts';
import type { DiagramLabReport } from '../../evaluation/domain/diagramLabHistory.ts';
import { createDiagramLabArchiveWriter } from '../../evaluation/application/diagramLabArchiveWriter.ts';
import type { DiagramLabArchiveRepository } from '../../evaluation/ports/diagramLabArchiveRepository.ts';
import type { buildScientificDiagramProtocolReport } from '../../evaluation/domain/scientificDiagramProtocol.ts';
import type { buildScientificDiagramFixtureReport } from '../../evaluation/domain/scientificDiagramFixtures.ts';
import type { buildScientificDiagramSensitivityReport } from '../../evaluation/domain/scientificDiagramSensitivity.ts';
import type { buildBlindVisualObservationReport } from '../../evaluation/domain/scientificDiagramBlindGraph.ts';

export function useLaboratoryReports(diagramArchive: DiagramLabArchiveRepository) {
  const [pilotImages, setPilotImages] = useState<Record<string, ImageInput[]>>({});
  const [pilotBusy, setPilotBusy] = useState(false);
  const [pilotUploadingCase, setPilotUploadingCase] = useState<string | null>(null);
  const [pilotCurrentCase, setPilotCurrentCase] = useState<string | null>(null);
  const [pilotMessage, setPilotMessageState] = useState('');
  const pilotMessageRef = useRef('');
  function setPilotMessage(message: string) {
    pilotMessageRef.current = message;
    setPilotMessageState(message);
  }
  const [diagramProtocolProgress, setDiagramProtocolProgress] = useState('');
  // Keep reports outside the conditionally mounted configuration workspace.
  // Switching to the network inspector must not discard a completed or partial benchmark.
  const [diagramProtocolReport, setDiagramProtocolReport] = useState<ReturnType<typeof buildScientificDiagramProtocolReport> | null>(null);
  const [diagramFixtureReport, setDiagramFixtureReport] = useState<(ReturnType<typeof buildScientificDiagramFixtureReport> & Pick<DiagramLabReport, 'resumeFingerprints' | 'resumeScope' | 'resumedFrom' | 'resumeHistory'>) | null>(null);
  const [diagramSensitivityReport, setDiagramSensitivityReport] = useState<ReturnType<typeof buildScientificDiagramSensitivityReport> | null>(null);
  const [diagramBlindGraphReport, setDiagramBlindGraphReport] = useState<ReturnType<typeof buildBlindVisualObservationReport> | null>(null);
  const [diagramHistoryRevision, setDiagramHistoryRevision] = useState(0);
  const [diagramHistoryError, setDiagramHistoryError] = useState('');
  const diagramArchiveWriter = useMemo(() => createDiagramLabArchiveWriter(diagramArchive), [diagramArchive]);
  const radarTrial = useRef<NonNullable<RadarMissingTestRequest['trial']> | null>(null);
  const activeDiagramReportRef = useRef<'fixture' | 'sensitivity' | 'graph' | 'personal' | null>(null);
  // Intermediate updates remain visible in the local archive, but a completed
  // battery is also saved explicitly before the next automatic battery starts.
  // The writer serializes calls and prevents late partial effects from
  // downgrading a finished report.
  useEffect(() => {
    const pending: Array<{ kind: 'fixture' | 'sensitivity' | 'graph' | 'personal'; report: DiagramLabReport }> = [];
    if (diagramFixtureReport) pending.push({ kind: 'fixture', report: diagramFixtureReport });
    if (diagramSensitivityReport) pending.push({ kind: 'sensitivity', report: diagramSensitivityReport });
    if (diagramBlindGraphReport) pending.push({ kind: 'graph', report: diagramBlindGraphReport });
    if (diagramProtocolReport) pending.push({ kind: 'personal', report: diagramProtocolReport });
    if (!pending.length) return;
    void Promise.all(pending.map(({ kind, report }) =>
      diagramArchiveWriter.save(report, pilotBusy && activeDiagramReportRef.current === kind ? 'running' : 'finished')))
      .then(() => {
        setDiagramHistoryError('');
        setDiagramHistoryRevision((value) => value + 1);
      })
      .catch((cause) => setDiagramHistoryError(cause instanceof Error ? cause.message : String(cause)));
  }, [diagramFixtureReport, diagramSensitivityReport, diagramBlindGraphReport, diagramProtocolReport, pilotBusy, diagramArchiveWriter]);

  async function persistFinishedDiagramReport(report: DiagramLabReport) {
    try {
      await diagramArchiveWriter.save(report, 'finished');
      setDiagramHistoryError('');
      setDiagramHistoryRevision((value) => value + 1);
    } catch (cause) {
      setDiagramHistoryError(cause instanceof Error ? cause.message : String(cause));
      throw cause;
    }
  }
  const blindGraphAbortRef = useRef<AbortController | null>(null);
  const pilotStopRef = useRef(false);
  return {
    pilotImages, setPilotImages, pilotBusy, setPilotBusy, pilotUploadingCase,
    setPilotUploadingCase, pilotCurrentCase, setPilotCurrentCase, pilotMessage, pilotMessageRef,
    setPilotMessage, diagramProtocolProgress, setDiagramProtocolProgress, diagramProtocolReport,
    setDiagramProtocolReport, diagramFixtureReport, setDiagramFixtureReport,
    diagramSensitivityReport, setDiagramSensitivityReport, diagramBlindGraphReport,
    setDiagramBlindGraphReport, diagramHistoryRevision, diagramHistoryError,
    setDiagramHistoryError, diagramArchiveWriter, radarTrial, activeDiagramReportRef,
    persistFinishedDiagramReport, blindGraphAbortRef, pilotStopRef,
  };
}
