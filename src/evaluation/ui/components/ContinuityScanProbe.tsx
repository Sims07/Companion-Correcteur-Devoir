import { useId, useRef, useState } from 'react';
import { Button, Field, StatusNotice } from '../../../shared/ui/design-system/index.ts';

type ReceivedFile = Pick<File, 'name' | 'type' | 'size'>;

/** Experiment only: keep the actual browser control visible to test macOS services. */
export function ContinuityScanProbe() {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [received, setReceived] = useState<ReceivedFile | null>(null);

  function reset() {
    if (inputRef.current) inputRef.current.value = '';
    setReceived(null);
  }

  return <details>
    <summary>Test de numérisation depuis l’iPhone</summary>
    <p>Sur le Mac, faites un clic droit sur le bouton de sélection natif ci-dessous.
      Si « Importer depuis l’iPhone » ou « Scanner des documents » apparaît, choisissez cette option.
      Sinon, essayez dans Safari hors de l’application installée.</p>
    <p>Utilisez un document fictif. Le test affiche uniquement les informations du fichier reçu :
      aucune copie n’est ajoutée au carnet, enregistrée par Companion ou envoyée à l’IA.</p>
    <Field label="Sélection native (PDF ou image)" htmlFor={inputId}>
      <input id={inputId} ref={inputRef} type="file" accept="application/pdf,.pdf,image/*"
        onChange={event => {
          const file = event.currentTarget.files?.[0];
          setReceived(file ? { name: file.name, size: file.size, type: file.type } : null);
          // Keep the metadata only; release the file and allow the same file to be tested again.
          event.currentTarget.value = '';
        }} />
    </Field>
    {received ? <>
      <StatusNotice tone={received.size > 0 ? 'success' : 'error'}>
        {received.size > 0 ? 'Fichier reçu par le navigateur' : 'Fichier reçu mais vide'} :
        {' '}{received.name} · {received.type || 'Type non renseigné'} · {received.size.toLocaleString('fr-FR')} octets.
      </StatusNotice>
      <Button variant="secondary" onClick={reset}>Effacer le résultat du test</Button>
    </> : <StatusNotice tone="info">En attente d’un fichier. Vous pouvez annuler la sélection à tout moment.</StatusNotice>}
  </details>;
}
