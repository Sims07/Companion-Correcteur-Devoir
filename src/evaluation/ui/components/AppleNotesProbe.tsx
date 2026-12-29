import { useId, useState } from 'react';
import { Button, Field, StatusNotice } from '../../../shared/ui/design-system/index.ts';
import { compareGradeFixture, localJsonExamples } from '../../domain/localJsonProbe.ts';
import { APPLE_NOTES_MAX_TEXT, APPLE_NOTES_MAX_RESULT, APPLE_NOTES_SHORTCUT_NAME, APPLE_NOTES_SHORTCUT_URL, buildAppleNotesPrompt, validateAppleNotesJson } from '../../domain/appleNotesProbe.ts';

export function AppleNotesProbe({onBeforeLaunch}: {onBeforeLaunch:()=>void}) {
  const inputId=useId(), resultId=useId(), promptId=useId();
  const [text,setText]=useState(localJsonExamples[0].text);
  const [raw,setRaw]=useState('');
  const [testedText,setTestedText]=useState('');
  const [pending,setPending]=useState(false);
  const [copied,setCopied]=useState(false);
  const [message,setMessage]=useState('Configurez le raccourci une fois, puis dictez une phrase fictive.');
  const [error,setError]=useState(false);
  const validation=raw.trim()?validateAppleNotesJson(raw):undefined;
  const benchmark=validation?.valid?compareGradeFixture(testedText||text,validation.result):undefined;
  const callback=typeof window==='undefined'?'':window.location.origin+window.location.pathname+'#/evaluation/custom/configuration/protocols';

  function changeText(value:string) {
    setText(value);setRaw('');setTestedText('');setCopied(false);setError(false);
    setMessage('Texte prêt. Lancez le raccourci pour l’interpréter.');
  }
  async function launch(openShortcut=true) {
    if(pending||!text.trim())return;
    setPending(true);setError(false);setCopied(false);setRaw('');
    setMessage('Préparation de la dictée fictive…');
    try {
      onBeforeLaunch();
      await navigator.clipboard.writeText(buildAppleNotesPrompt(text));
      setTestedText(text);setCopied(true);
      setMessage(openShortcut?'Prompt copié. Le raccourci Apple s’ouvre ; s’il reste fermé, utilisez le lien ci-dessous sans changer le presse-papiers.':'Prompt copié. Ouvrez le raccourci avec le lien ci-dessous, sans changer le presse-papiers.');
      // The URL contains only the shortcut name and input mode, never the prompt
      // or student information. Safari may require a second explicit tap.
      if(openShortcut)try { window.location.assign(APPLE_NOTES_SHORTCUT_URL); } catch { /* explicit link below */ }
    } catch {
      setError(true);setMessage('Impossible de copier automatiquement. Copiez le prompt manuellement, puis ouvrez le raccourci.');
    } finally {setPending(false);}
  }
  async function pasteResult() {
    if(pending)return;
    setPending(true);setError(false);
    try {
      const result=await navigator.clipboard.readText();
      if(result.length>APPLE_NOTES_MAX_RESULT){setRaw('');setError(true);setMessage('Réponse trop longue. Copiez uniquement le JSON.');return;}
      setRaw(result);setCopied(false);
      if(!testedText)setTestedText(text);
      setMessage('Réponse récupérée. Vérifiez le JSON ; aucune note réelle n’est modifiée.');
    } catch {setError(true);setMessage('L’accès au presse-papiers a été refusé. Collez le JSON dans la case ci-dessous.');}
    finally{setPending(false);}
  }
  return <details>
    <summary>POC : Apple Intelligence (Cloud)</summary>
    <p>Le raccourci utilise le modèle Apple choisi sur l’iPhone. Cloud signifie un traitement en ligne. Utilisez exclusivement des dictées fictives anonymes, sans nom ni devoir réel. Le résultat ne modifie aucune note.</p>
    <details>
      <summary>Configuration unique du raccourci iPhone</summary>
      <ol>
        <li>Dans Raccourcis, nommez le raccourci exactement <strong>{APPLE_NOTES_SHORTCUT_NAME}</strong>.</li>
        <li>Ajoutez une condition : si « Entrée du raccourci » commence par COMPAGNON_POC_V1, continuez ; sinon arrêtez le raccourci. N’envoyez jamais un presse-papiers qui ne commence pas par cette marque.</li>
        <li>Dans « Utiliser un modèle », choisissez Cloud (ou Sur l’appareil pour un test distinct) et utilisez la variable « Entrée du raccourci » comme prompt. Désactivez le suivi interactif.</li>
        <li>Ajoutez « Copier dans le presse-papiers » avec la réponse du modèle. Enlevez l’action d’affichage de la réponse.</li>
        <li>Revenez dans Compagnon, puis récupérez le JSON. Vous pouvez ajouter en dernière action « Ouvrir les URL » avec cette adresse fixe, sans données : <code>{callback}</code>. Le retour à la PWA dépend d’iOS.</li>
      </ol>
    </details>
    <p><strong>Barème fictif :</strong> Q1 /4 · Q2 /3 · Q3 /3.</p>
    <Field label="Dictée fictive pour Apple" htmlFor={inputId}><textarea id={inputId} value={text} maxLength={APPLE_NOTES_MAX_TEXT} rows={3} disabled={pending} onChange={event=>changeText(event.target.value)} /></Field>
    <div>{localJsonExamples.map(example=><Button key={example.label} variant="secondary" disabled={pending} onClick={()=>changeText(example.text)}>{example.label}</Button>)}</div>
    <Button disabled={pending||!text.trim()} onClick={()=>void launch()}>Interpréter via Apple</Button>{' '}
    {copied&&<a href={APPLE_NOTES_SHORTCUT_URL}>Ouvrir le raccourci maintenant</a>}{' '}
    <Button variant="secondary" disabled={pending} onClick={()=>void pasteResult()}>Récupérer le JSON</Button>
    <details>
      <summary>Copie manuelle si nécessaire</summary>
      <Field label="Prompt à transmettre au raccourci" htmlFor={promptId}><textarea id={promptId} value={text.trim()?buildAppleNotesPrompt(text):''} readOnly rows={5}/></Field>
      <Button variant="secondary" disabled={pending||!text.trim()} onClick={()=>void launch(false)}>Copier le prompt</Button>
      <p>Après avoir copié ce texte, ouvrez le raccourci avec le lien qui apparaît au-dessus. Ne transmettez aucun autre contenu du presse-papiers.</p>
    </details>
    <StatusNotice tone={error?'error':'info'}>{message}</StatusNotice>
    <Field label="JSON retourné par Apple" htmlFor={resultId}><textarea id={resultId} value={raw} maxLength={APPLE_NOTES_MAX_RESULT} rows={4} disabled={pending} onChange={event=>{setRaw(event.target.value);setTestedText(text);setError(false);}}/></Field>
    {validation&&!validation.valid&&<StatusNotice tone="error">{validation.error}</StatusNotice>}
    {validation?.valid&&<div>
      {validation.result.status==='clarification'?<StatusNotice tone="info">Clarification : {validation.result.message}</StatusNotice>:<p>Notes proposées : {validation.result.notes.map(pair=>pair.question+' : '+pair.points.toLocaleString('fr-FR')).join(' · ')}</p>}
      {benchmark!==undefined&&<StatusNotice tone={benchmark?'success':'error'}>{benchmark?'Cas fictif réussi : toutes les valeurs attendues correspondent.':'Cas fictif échoué : les valeurs ne correspondent pas.'}</StatusNotice>}
      {benchmark===undefined&&<p>Vérifiez les correspondances avec la dictée. Un JSON valide ne prouve pas sa fidélité.</p>}
    </div>}
  </details>;
}
