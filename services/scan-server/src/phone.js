"use strict";
const input = document.getElementById("file");
const send = document.getElementById("send");
const stop = document.getElementById("stop");
const status = document.getElementById("status");
const [id, token] = location.hash.slice(1).split(".");
const validPair = /^[0-9a-f]{64}$/.test(id || "") && /^[0-9a-f]{64}$/.test(token || "");
let controller;
let sent = false;
if (!validPair) status.textContent = "Lien invalide. Scannez un nouveau QR code dans Companion.";
input.addEventListener("change", () => {
    send.disabled = !validPair || sent || !input.files.length;
    document.getElementById("selection").textContent = input.files[0]?.name || "";
});
stop.addEventListener("click", () => controller?.abort());
send.addEventListener("click", async () => {
    const file = input.files[0];
    if (!validPair || !file || controller || sent) return;
    if (file.size === 0 || file.size > 20 * 1024 * 1024) {
        status.textContent = "Choisissez un fichier non vide de 20 Mio maximum.";
        return;
    }
    const fallbackTypes = {pdf:"application/pdf", jpg:"image/jpeg", jpeg:"image/jpeg", png:"image/png", webp:"image/webp"};
    const mime = file.type || fallbackTypes[file.name.split(".").pop().toLowerCase()];
    if (!Object.values(fallbackTypes).includes(mime)) { status.textContent = "Format non pris en charge. Choisissez PDF, JPEG, PNG ou WebP."; return; }
    controller = new AbortController();
    const timeout = setTimeout(() => controller?.abort(), 65000);
    input.disabled = send.disabled = true;
    stop.hidden = false;
    status.className = "ds-status-notice ds-status-notice--info";
    status.textContent = "Envoi en cours…";
    try {
        const response = await fetch("/v1/sessions/" + id + "/file", {
            method:"POST", headers:{"Authorization":"Bearer " + token,
                "Content-Type":mime, "X-Scan-Filename":encodeURIComponent(file.name)}, body:file,
            cache:"no-store", signal:controller.signal
        });
        if (!response.ok) throw new Error(await response.text());
        sent = true;
        status.className = "ds-status-notice ds-status-notice--success";
        status.textContent = "Fichier envoyé. Vérifiez la réception sur Companion.";
        input.value = "";
    } catch (error) {
        status.className = "ds-status-notice ds-status-notice--error";
        status.textContent = error.name === "AbortError" ? "Envoi interrompu." : "Envoi impossible : " + error.message;
    } finally {
        clearTimeout(timeout);
        controller = undefined;
        stop.hidden = true;
        input.disabled = sent;
        send.disabled = sent || !input.files.length;
    }
});
