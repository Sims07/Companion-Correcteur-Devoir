import { useId, useEffect, useState, useSyncExternalStore } from 'react';
import { AppleAudioNotesProbe } from './AppleAudioNotesProbe.tsx';
import { AppleNotesProbe } from './AppleNotesProbe.tsx';
import { Button, Field, StatusNotice } from '../../../shared/ui/design-system/index.ts';
import { compareGradeFixture, localJsonExamples, validateGradeJson, type JsonRequest, type JsonResponse } from '../../domain/localJsonProbe.ts';

type ProbeState = { phase:'idle'|'preparing'|'ready'|'running'|'done'|'error'; message:string; text:string; raw?:string; testedText?:string; loadingMs?:number; inferenceMs?:number; startedAt?:number };
let state: ProbeState = {phase:'idle',message:'Préparez le modèle pour interpréter le texte.',text:localJsonExamples[0].text};
const listeners = new Set<() => void>();
const snapshot = () => state;
const subscribe = (listener:()=>void) => {listeners.add(listener);return () => {listeners.delete(listener);};};
function patch(changes:Partial<ProbeState>) { state={...state,...changes};listeners.forEach(listener=>listener()); }
let worker: Worker|undefined;
let generation=0;
function release(message='Modèle libéré. Préparez-le pour recommencer.') {
  generation++;
  worker?.terminate();
  worker=undefined;
  patch({phase:'idle',message,raw:undefined,testedText:undefined,loadingMs:undefined,inferenceMs:undefined,startedAt:undefined});
}
function prepare(offline:boolean) {
  release();
  const id=generation;
  patch({phase:'preparing',message:offline?'Rechargement du cache local…':'Chargement du modèle local…',startedAt:Date.now()});
  try {
    worker=new Worker(new URL('./localJson.worker.ts', import.meta.url),{type:'module'});
    worker.onmessage=(event:MessageEvent<JsonResponse>)=>{
      if (id!==generation) return;
      const response=event.data;
      if(response.kind==='progress') patch({message:response.message});
      else if(response.kind==='prepared') patch({phase:'ready',loadingMs:response.elapsed,message:'Modèle chargé. Vous pouvez interpréter le texte.'});
      else if(response.kind==='result') patch({phase:'done',raw:response.raw,inferenceMs:response.elapsed,message:'Réponse brute reçue. Vérifiez le résultat ci-dessous.'});
      else patch({phase:'error',message:response.message});
    };
    worker.onerror=event=>{if(id===generation) patch({phase:'error',message:event.message||'Échec du moteur local.'});};
    worker.postMessage({kind:'prepare',offline} satisfies JsonRequest);
  } catch(error) { patch({phase:'error',message:error instanceof Error?error.message:'Impossible de préparer le modèle.'}); }
}
function interpret() {
  if(!worker||!['ready','done'].includes(state.phase)||!state.text.trim()) return;
  patch({phase:'running',testedText:state.text,raw:undefined,inferenceMs:undefined,startedAt:Date.now(),message:'Génération locale du JSON…'});
  worker.postMessage({kind:'interpret',text:state.text} satisfies JsonRequest);
}
const seconds=(ms:number)=> (ms/1000).toFixed(1).replace('.',',')+' s';
export function LocalJsonProbe(){
  const current=useSyncExternalStore(subscribe,snapshot);
  const inputId=useId();
  const busy=['preparing','running'].includes(current.phase);
  const [elapsed,setElapsed]=useState(0);
  useEffect(()=>{
    if(!busy||!current.startedAt) return;
    const start=current.startedAt;
    const tick=setInterval(()=>setElapsed(Date.now()-start),500);
    return ()=>clearInterval(tick);
  },[busy,current.startedAt]);
  const validation=current.raw!==undefined?validateGradeJson(current.raw):undefined;
  const benchmark=validation?.valid&&current.testedText!==undefined?compareGradeFixture(current.testedText,validation.result):undefined;
  return <><details>
    <summary>POC : dictée clavier et JSON sur le téléphone</summary>
    <p>Utilisez le micro du clavier iOS ou saisissez une phrase fictive. Le texte arrivant dans le champ est traité par Qwen 2.5 0,5B Instruct (q8, WASM CPU), sans serveur. Le service de dictée du clavier iOS reste choisi par iOS ; seul le traitement JSON est local ici.</p>
    <p>Modèle expérimental, environ 550 Mo à télécharger au premier chargement. Libérez d’abord le modèle Whisper s’il est actif. Safari peut manquer de mémoire. Le prompt demande du JSON, sans garantie de génération contrainte ; la réponse est validée ensuite.</p>
    <p><strong>Barème fictif :</strong> Q1 /4 · Q2 /3 · Q3 /3.</p>
    <Field label="Texte dicté ou saisi" htmlFor={inputId}><textarea id={inputId} value={current.text} maxLength={500} rows={3} disabled={busy} onChange={event=>patch({text:event.target.value,raw:undefined,testedText:undefined,inferenceMs:undefined})}/></Field>
    <div>{localJsonExamples.map(example=><Button key={example.label} variant="secondary" disabled={busy} onClick={()=>patch({text:example.text,raw:undefined,testedText:undefined,inferenceMs:undefined})}>{example.label}</Button>)}</div>
    <Button disabled={busy} onClick={()=>prepare(false)}>Préparer en ligne</Button>{' '}
    <Button variant="secondary" disabled={busy} onClick={()=>prepare(true)}>Tester depuis le cache</Button>{' '}
    <Button disabled={busy||!['ready','done'].includes(current.phase)||!current.text.trim()} onClick={interpret}>Interpréter le texte</Button>{' '}
    {busy?<Button variant="secondary" onClick={()=>release('Test arrêté. Le texte fictif est conservé.')}>Arrêter le test</Button>:<Button variant="secondary" onClick={()=>{release();patch({text:''});}}>Effacer le test et libérer le modèle</Button>}
    <StatusNotice tone={current.phase==='error'?'error':'info'}>{current.message}</StatusNotice>
    {busy&&<p>Durée de l’étape : {seconds(elapsed)}</p>}
    {current.loadingMs!==undefined&&<p>Chargement : {seconds(current.loadingMs)}</p>}
    {current.inferenceMs!==undefined&&<p>Génération : {seconds(current.inferenceMs)}</p>}
    {current.raw!==undefined&&<><p><strong>Réponse JSON brute :</strong></p><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{current.raw||'(vide)'}</pre></>}
    {validation&&!validation.valid&&<StatusNotice tone="error">{validation.error}</StatusNotice>}
    {validation?.valid&&<div>
      {validation.result.status==='clarification'?<StatusNotice tone="info">Clarification demandée : {validation.result.message}</StatusNotice>:<p>Contrat JSON valide, sens à vérifier : {validation.result.notes.map(pair=>pair.question+' : '+pair.points.toLocaleString('fr-FR')).join(' · ')}</p>}
      {benchmark!==undefined&&<StatusNotice tone={benchmark?'success':'error'}>{benchmark?'Cas fictif réussi : toutes les valeurs attendues correspondent.':'Cas fictif échoué : la réponse ne correspond pas aux valeurs ou à la clarification attendues.'}</StatusNotice>}
      {benchmark===undefined&&<p>Pour ce texte libre, comparez les notes proposées avec la dictée d’origine. Un JSON valide ne prouve pas une interprétation correcte.</p>}
    </div>}
    <p>Test hors ligne : préparez le modèle en ligne, fermez la PWA, passez en mode avion (Wi-Fi coupé), rouvrez puis cliquez « Tester depuis le cache ». Les poids peuvent être évincés. Aucun texte ni note n’est enregistré.</p>
  </details><AppleNotesProbe onBeforeLaunch={()=>release('Modèle Qwen libéré pour le test Apple.')}/><AppleAudioNotesProbe onBeforeLaunch={()=>release('Modèle Qwen libéré pour le test audio Apple.')}/></>;
}
