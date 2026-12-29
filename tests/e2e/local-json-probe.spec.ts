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
