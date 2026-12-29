import { expect,test } from '@playwright/test';
import { openCustomTests } from './helpers/evaluation-models.ts';
test('local JSON probe uses explicit preparation, catches semantic errors, and never writes notes',async({page})=>{
  await page.addInitScript(()=>{
    const OriginalWorker=window.Worker;
    class FakeWorker {
      onmessage?: (event:{data:unknown})=>void;
      private stopped=false;
      postMessage(request:{kind:string;offline?:boolean;text?:string}){
        setTimeout(()=>{
          if(this.stopped)return;
          if(request.kind==='prepare') this.onmessage?.({data:request.offline?{kind:'error',message:'Fichier absent du cache local'}:{kind:'prepared',elapsed:100}});
          else this.onmessage?.({data:{kind:'result',elapsed:123,raw:request.text?.includes('1,75')?
            '{"status":"ok","notes":[{"question":"Q1","points":1.5},{"question":"Q3","points":0}],"message":""}':
            '{"status":"ok","notes":[{"question":"Q1","points":1},{"question":"Q2","points":2},{"question":"Q3","points":3}],"message":""}'}});
        },300);
      }
      terminate(){this.stopped=true;}
    }
    window.Worker=new Proxy(OriginalWorker,{construct(target,args){return String(args[0]).includes('localJson.worker')?new FakeWorker():Reflect.construct(target,args);}});
  });
  await page.goto('/');
  await page.getByRole('button',{name:'Laboratoire'}).click();
  await openCustomTests(page);
  const probe=page.locator('details').filter({has:page.getByText('POC : dictée clavier et JSON sur le téléphone',{exact:true})});
  await probe.locator('summary').click();
  await expect(probe.getByRole('button',{name:'Interpréter le texte'})).toBeDisabled();
  await probe.getByRole('button',{name:'Préparer en ligne'}).click();
  await expect(probe.getByRole('button',{name:'Préparer en ligne'})).toBeDisabled();
  await probe.getByRole('button',{name:'Arrêter le test'}).click();
  await expect(probe.getByRole('status')).toContainText('Test arrêté');
  await probe.getByRole('button',{name:'Tester depuis le cache'}).click();
  await expect(probe.getByRole('alert')).toContainText('Fichier absent du cache local');
  await probe.getByRole('button',{name:'Préparer en ligne'}).click();
  await expect(probe.getByRole('button',{name:'Interpréter le texte'})).toBeEnabled();
  await probe.getByRole('button',{name:'Interpréter le texte'}).click();
  await expect(probe.getByRole('button',{name:'Interpréter le texte'})).toBeDisabled();
  await expect(probe.getByText('Cas fictif réussi',{exact:false})).toBeVisible();
  await expect(probe.locator('pre')).toContainText('"question":"Q3","points":3');
  await probe.getByRole('button',{name:'Décimales et zéro'}).click();
  await probe.getByRole('button',{name:'Interpréter le texte'}).click();
  await expect(probe.getByRole('alert')).toContainText('Cas fictif échoué');
  await expect(probe.locator('pre')).toContainText('"points":1.5');
  await probe.getByRole('button',{name:'Effacer le test et libérer le modèle'}).click();
  await expect(probe.getByLabel('Texte dicté ou saisi')).toHaveValue('');
  await expect(probe.locator('pre')).toHaveCount(0);
});

test('Apple notes bridge copies only the guarded prompt, validates pasted JSON, and does not put grades in a URL',async({page})=>{
  await page.addInitScript(()=>{
    const clipboard={value:''};
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
      writeText:async(value:string)=>{clipboard.value=value;},
      readText:async()=>clipboard.value,
    }});
    Object.assign(window,{fakeAppleClipboard:clipboard});
  });
  await page.goto('/');
  await page.getByRole('button',{name:'Laboratoire'}).click();
  await openCustomTests(page);
  const probe=page.locator('details').filter({has:page.getByText('POC : Apple Intelligence (Cloud)',{exact:true})});
  await probe.locator('summary').first().click();
  await probe.getByRole('button',{name:'Trois notes décimales'}).click();
  await probe.getByText('Copie manuelle si nécessaire',{exact:true}).click();
  await probe.getByRole('button',{name:'Copier le prompt'}).click();
  const link=probe.getByRole('link',{name:'Ouvrir le raccourci maintenant'});
  await expect(link).toHaveAttribute('href','shortcuts://run-shortcut?name=Compagnon%20Notes&input=clipboard');
  expect(await page.evaluate(()=> (window as unknown as {fakeAppleClipboard:{value:string}}).fakeAppleClipboard.value)).toContain('COMPAGNON_POC_V1');
  expect(await page.evaluate(()=> (window as unknown as {fakeAppleClipboard:{value:string}}).fakeAppleClipboard.value)).toContain('1,75 point pour Q1');
  await page.evaluate(()=>{(window as unknown as {fakeAppleClipboard:{value:string}}).fakeAppleClipboard.value='{"Q1":1.75,"Q2":0,"Q3":2.5}';});
  await probe.getByRole('button',{name:'Récupérer le JSON'}).click();
  await expect(probe.getByText('Cas fictif réussi',{exact:false})).toBeVisible();
  await probe.getByLabel('JSON retourné par Apple').fill('{"Q1":9}');
  await expect(probe.getByRole('alert')).toContainText('hors barème');
  await probe.getByLabel('JSON retourné par Apple').fill('{"Q1":1.5,"Q2":0,"Q3":2.5}');
  await expect(probe.getByRole('alert')).toContainText('Cas fictif échoué');
});

test('Apple audio shortcut launches without inbound clipboard, rejects stale results and survives reload',async({page})=>{
  await page.addInitScript(()=>{
    const clipboard={value:'existing clipboard',writes:0,delay:false,release:undefined as (()=>void)|undefined};
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
      writeText:async(value:string)=>{clipboard.value=value;clipboard.writes++;},
      readText:async()=>{const value=clipboard.value;if(clipboard.delay)await new Promise<void>(resolve=>{clipboard.release=resolve;});return value;},
    }});
    Object.assign(window,{fakeAudioClipboard:clipboard});
  });
  await page.goto('/');
  await page.getByRole('button',{name:'Laboratoire'}).click();
  await openCustomTests(page);
  const probe=page.locator('details').filter({has:page.getByText('POC : dictée audio Apple sans clavier',{exact:true})});
  await probe.locator('summary').first().click();
  await probe.getByLabel('Cas de dictée audio').selectOption({label:'Trois notes décimales'});
  await expect(probe.getByRole('button',{name:'Récupérer le JSON audio'})).toBeDisabled();
  await probe.getByRole('button',{name:'Dicter avec Apple'}).click();
  await expect(probe.getByRole('button',{name:'Dicter avec Apple'})).toBeDisabled();
  const link=probe.getByRole('link',{name:'Ouvrir le raccourci audio si nécessaire'});
  const url=new URL((await link.getAttribute('href'))!);
  const marker=url.searchParams.get('text')!;
  expect(marker).toMatch(/^COMPAGNON_AUDIO_POC_V1:[a-f0-9]{32}$/);
  expect(url.searchParams.get('input')).toBe('text');
  expect(url.searchParams.get('name')).toBe('Compagnon Notes Audio');
  expect(await page.evaluate(()=> (window as unknown as {fakeAudioClipboard:{writes:number}}).fakeAudioClipboard.writes)).toBe(0);
  await page.reload();
  await expect(probe.getByRole('button',{name:'Dicter avec Apple'})).toBeDisabled();
  await expect(link).toHaveAttribute('href',url.href);
  await probe.getByRole('button',{name:'Récupérer le JSON audio'}).click();
  await expect(probe.getByRole('alert')).toContainText('ne correspond pas');
  await page.evaluate(value=>{(window as unknown as {fakeAudioClipboard:{value:string}}).fakeAudioClipboard.value=value;},marker+'\n{"Q1":9}');
  await probe.getByRole('button',{name:'Récupérer le JSON audio'}).click();
  await expect(probe.getByRole('alert')).toContainText('hors barème');
  await page.evaluate(value=>{(window as unknown as {fakeAudioClipboard:{value:string}}).fakeAudioClipboard.value=value;},marker+'\n{"Q1":1.75,"Q2":0,"Q3":2.5}');
  await probe.getByRole('button',{name:'Récupérer le JSON audio'}).click();
  await expect(probe.getByText('Cas audio réussi',{exact:false})).toBeVisible();
  await probe.getByRole('button',{name:'Dicter avec Apple'}).click();
  const fresh=new URL((await link.getAttribute('href'))!).searchParams.get('text')!;
  expect(fresh).not.toBe(marker);
  await probe.getByRole('button',{name:'Récupérer le JSON audio'}).click();
  await expect(probe.getByRole('alert')).toContainText('ne correspond pas');
  await page.evaluate(value=>{const clipboard=(window as unknown as {fakeAudioClipboard:{value:string;delay:boolean}}).fakeAudioClipboard;clipboard.value=value;clipboard.delay=true;},fresh+'\n{"Q1":1.75,"Q2":0,"Q3":2.5}');
  await probe.getByRole('button',{name:'Récupérer le JSON audio'}).click();
  await expect(probe.getByRole('button',{name:'Récupérer le JSON audio'})).toBeDisabled();
  await probe.getByRole('button',{name:'Annuler le test audio'}).click();
  await page.evaluate(()=>{(window as unknown as {fakeAudioClipboard:{release?:()=>void}}).fakeAudioClipboard.release?.();});
  await expect(probe.getByText('Test annulé.',{exact:false})).toBeVisible();
  await expect(probe.getByRole('button',{name:'Dicter avec Apple'})).toBeEnabled();
  await expect(probe.getByText('Cas audio réussi',{exact:false})).toHaveCount(0);
  await expect(probe.getByRole('button',{name:'Récupérer le JSON audio'})).toBeDisabled();
});
