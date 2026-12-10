import { useEffect, useRef, useState } from 'react';
import { Button, DesignSystemSelect, Field, StatusNotice, TextInput } from '../../shared/ui/design-system/index.ts';
import type { VoiceDictationSettings, VoiceNotebookPort } from '../ports/voiceNotebook.ts';
import './voiceNotebook.css';

interface Props {
  voice: Pick<VoiceNotebookPort, 'listModels'>;
  settings: VoiceDictationSettings;
  onChange: (settings: VoiceDictationSettings) => void;
}

export function VoiceDictationSettingsPanel({ voice, settings, onChange }: Props) {
  const { connection, relay, relayToken } = settings;
  const [catalogue, setCatalogue] = useState<{ endpoint: string; models: string[] } | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'error' | 'info'; text: string } | null>(null);
  const [started, setStarted] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const pending = useRef<AbortController | null>(null);
  const models = catalogue?.endpoint === connection.endpoint ? catalogue.models : null;

  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (started === null) return;
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 250);
    return () => clearInterval(timer);
  }, [started]);

  function updateConnection(patch: Partial<typeof connection>) {
    setFeedback(null);
    setCatalogue(null);
    onChange({ ...settings, connection: { ...connection, ...patch } });
  }

  async function testConnection() {
    if (pending.current || !connection.endpoint.trim()) return;
    const controller = new AbortController();
    pending.current = controller;
    setElapsed(0);
    setStarted(Date.now());
    setFeedback(null);
    try {
      const list = await voice.listModels(connection, controller.signal);
      if (pending.current !== controller || controller.signal.aborted) return;
      const selected = list.includes(connection.model) ? connection.model : list.length === 1 ? list[0] : '';
      setCatalogue({ endpoint: connection.endpoint, models: list });
      onChange({ ...settings, connection: { ...connection, model: selected } });
      setFeedback({ tone: 'info', text: list.length === 0
        ? 'LM Studio répond, mais ne propose aucun modèle.'
        : selected ? 'LM Studio est joignable. Le modèle sélectionné est dans son catalogue.'
          : 'LM Studio est joignable. Choisissez un modèle dans la liste.' });
    } catch (error) {
      if (pending.current === controller && !controller.signal.aborted) {
        setFeedback({ tone: 'error', text: error instanceof Error ? error.message : 'Le test de connexion a échoué.' });
      }
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setStarted(null);
      }
    }
  }

  const busy = started !== null;

  return <section className="voice-notebook-panel" aria-labelledby="voice-settings-title">
    <h3 id="voice-settings-title">Connexion de dictée</h3>
    <p>Ces réglages servent au Carnet de correction, sans modifier la correction automatique. Les valeurs de dictée restent en mémoire jusqu’au rechargement de l’application.</p>
    <div className="voice-notebook-input-grid">
      <Field label="Adresse du relais Whisper" htmlFor="voice-relay" hint="Adresse HTTPS donnée par le lanceur du Mac mini.">
        <TextInput id="voice-relay" type="url" value={relay} disabled={busy}
          onChange={(event) => onChange({ ...settings, relay: event.target.value, relayToken: '' })} />
      </Field>
      <Field label="Jeton du relais Whisper" htmlFor="voice-relay-token">
        <TextInput id="voice-relay-token" type="password" autoComplete="off" value={relayToken} disabled={busy}
          onChange={(event) => onChange({ ...settings, relayToken: event.target.value })} />
      </Field>
      <Field label="Adresse LM Studio pour la dictée" htmlFor="voice-lm">
        <TextInput id="voice-lm" type="url" value={connection.endpoint} disabled={busy}
          onChange={(event) => updateConnection({ endpoint: event.target.value, model: '', token: '' })} />
      </Field>
      <Field label="Jeton LM Studio pour la dictée (facultatif)" htmlFor="voice-model-token">
        <TextInput id="voice-model-token" type="password" autoComplete="off" value={connection.token} disabled={busy}
          onChange={(event) => updateConnection({ token: event.target.value })} />
      </Field>
      <Field label="Modèle LM Studio pour la dictée" htmlFor="voice-model">
        <DesignSystemSelect id="voice-model" value={connection.model} disabled={busy || !models?.length}
          onChange={(event) => onChange({ ...settings, connection: { ...connection, model: event.target.value } })}>
          <option value="">{models?.length ? 'Choisir un modèle' : 'Tester LM Studio pour afficher les modèles'}</option>
          {!models && connection.model && <option value={connection.model}>{connection.model}</option>}
          {models?.map(model => <option key={model} value={model}>{model}</option>)}
        </DesignSystemSelect>
      </Field>
    </div>
    <div className="voice-notebook-row">
      <Button onClick={() => { void testConnection(); }} disabled={busy || !connection.endpoint.trim()}>Tester la connexion à LM Studio</Button>
      {busy && <>
        <Button variant="secondary" onClick={() => {
          pending.current?.abort();
          pending.current = null;
          setStarted(null);
          setFeedback({ tone: 'info', text: 'Test arrêté.' });
        }}>Arrêter le test LM Studio</Button>
        <span role="status">Lecture du catalogue LM Studio <span aria-hidden="true">· {elapsed} s</span></span>
      </>}
    </div>
    {feedback && <StatusNotice tone={feedback.tone}>{feedback.text}</StatusNotice>}
  </section>;
}
