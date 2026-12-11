import type { VoiceTurnTrace } from '../../shared/ports/voiceInterpretationTrace.ts';
import type { VoiceNotebookWorkbookPort } from './voiceNotebookWorkbook.ts';
import type { Notebook } from '../domain/voiceNotebook.ts';

export interface VoiceNotebookConnection { endpoint: string; model: string; token: string }

export interface VoiceDictationSettings {
  relay: string;
  relayToken: string;
  relayTokenRemembered?: boolean;
  connection: VoiceNotebookConnection;
}

export interface VoiceDictationPreferences {
  load(): VoiceDictationSettings | null;
  save(settings: VoiceDictationSettings): boolean;
  rememberRelayToken(endpoint: string, token: string): boolean;
  forgetRelayToken(): boolean;
}

export interface VoiceNotebookPort {
  workbook?: VoiceNotebookWorkbookPort;
  preferences?: VoiceDictationPreferences;
  load(assignmentId: string): Notebook | null;
  save(next: Notebook, expectedRevision: number | null): void;
  remove(assignmentId: string): void;
  listModels(connection: Pick<VoiceNotebookConnection, 'endpoint' | 'token'>, signal: AbortSignal): Promise<string[]>;
  transcribe(audio: Blob, endpoint: string, token: string, signal: AbortSignal, trace?: VoiceTurnTrace): Promise<string>;
  interpret(notebook: Notebook, text: string, connection: VoiceNotebookConnection, signal: AbortSignal, trace?: VoiceTurnTrace): Promise<unknown>;
}
