"use strict";
const input = document.getElementById("files"), send = document.getElementById("send"), stop = document.getElementById("stop"), status = document.getElementById("status"), selection = document.getElementById("selection");
const [id, token] = location.hash.slice(1).split(".");
const valid = /^[0-9a-f]{64}$/.test(id || "") && /^[0-9a-f]{64}$/.test(token || "");
let files = [], index = 0, controller, done = false;
function tone(value) { status.className = "ds-status-notice ds-status-notice--" + value; }
if (!valid) status.textContent = "Lien invalide. Scannez un nouveau QR code.";
input.addEventListener("change", () => {
    files = Array.from(input.files);
    selection.textContent = `${files.length} PDF sélectionné(s)`;
    const validSelection = files.length > 0 && files.length <= 100 && files.every(file => /\.pdf$/i.test(file.name) && file.size > 0 && file.size <= 20 * 1024 * 1024) && files.reduce((total,file)=>total+file.size,0)<=128*1024*1024;
    send.disabled = !valid || !validSelection;
    tone(validSelection ? "info" : "error");
    status.textContent = validSelection ? "Prêt à envoyer." : "Sélectionnez 1 à 100 PDF (20 Mio chacun, 128 Mio au total).";
});
stop.addEventListener("click", () => controller?.abort());
async function post(path, headers, body) {
    const response = await fetch(`/v2/batches/${id}/${path}`, {method:"POST", headers:{Authorization:"Bearer "+token,...headers},body,cache:"no-store",signal:controller.signal});
    if (!response.ok) throw new Error(await response.text());
}
send.addEventListener("click", async () => {
    if (!valid || controller || done || send.disabled) return;
    input.disabled = send.disabled = true;
    stop.hidden = false;
    controller = new AbortController();
    tone("info");
    try {
        for (;index<files.length;index++) {
            const file=files[index];
            status.textContent=`Envoi ${index+1}/${files.length}…`;
            const timeout=setTimeout(()=>controller?.abort(),65000);
            try{await post(`files/${index}`, {"Content-Type":"application/pdf","X-Scan-Filename":encodeURIComponent(file.name)}, file);}finally{clearTimeout(timeout);}
        }
        const timeout=setTimeout(()=>controller?.abort(),10000);
        try{await post(`finish/${files.length}`,{},undefined);}finally{clearTimeout(timeout);}
        done=true;
        tone("success");
        status.textContent=`${files.length} copie(s) envoyée(s). Attendez la confirmation d'import dans Companion avant de supprimer les PDF locaux.`;
        input.value="";files=[];
    } catch (error) {
        tone("error");
        status.textContent=(error.name==="AbortError"?"Envoi interrompu.":`Envoi impossible : ${error.message}`)+" Appuyez sur Reprendre pour continuer sans renvoyer les fichiers confirmés.";
        send.textContent="Reprendre l’envoi";
    } finally {controller=undefined;stop.hidden=true;send.disabled=done;}
});
