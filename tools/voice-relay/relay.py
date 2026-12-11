#!/usr/bin/env python3
"""Authenticated, loopback-only browser audio relay for a local whisper.cpp server."""

import hmac
import http.client
import io
import json
import os
import re
import secrets
import subprocess
import threading
import wave
from dataclasses import dataclass
from email import policy
from email.parser import BytesParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit


ROUTE = "/v1/audio/transcriptions"
MAX_UPLOAD = 4 * 1024 * 1024
MAX_REPLY = 32 * 1024
SAMPLE_RATE = 16000
MAX_SECONDS = 30
MAX_PCM = MAX_SECONDS * SAMPLE_RATE * 2
MAX_PROMPT_BYTES = 512
DEMUXERS = {
    "audio/webm": "matroska",
    "video/webm": "matroska",
    "audio/mp4": "mov",
    "video/mp4": "mov",
    "audio/ogg": "ogg",
    "audio/wav": "wav",
    "audio/wave": "wav",
    "audio/x-wav": "wav",
}


class RelayError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


@dataclass(frozen=True)
class Config:
    origin: str
    token: str
    port: int = 8091
    whisper_port: int = 8081

    def __post_init__(self):
        origin = urlsplit(self.origin)
        if (
            origin.scheme != "https"
            or not origin.hostname
            or origin.username is not None
            or self.origin != f"https://{origin.netloc}"
            or re.search(r"[\s\\]", self.origin)
        ):
            raise ValueError("COMPANION_VOICE_ORIGIN doit être une origine HTTPS exacte sans chemin.")
        if not re.fullmatch(r"[A-Za-z0-9._~-]{32,128}", self.token):
            raise ValueError("COMPANION_VOICE_TOKEN doit contenir 32 à 128 caractères URL-safe.")
        if not all(1024 <= p <= 65535 for p in (self.port, self.whisper_port)) or self.port == self.whisper_port:
            raise ValueError("Les ports locaux doivent être distincts et compris entre 1024 et 65535.")


def read_audio(content_type, body):
    """Extract one audio part. Ignore neither unexpected fields nor duplicates."""
    if "\r" in content_type or "\n" in content_type or len(content_type) > 256:
        raise RelayError(400, "Formulaire audio invalide.")
    envelope = (
        f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode("latin-1") + body
    )
    try:
        message = BytesParser(policy=policy.default).parsebytes(envelope)
    except (ValueError, RecursionError):
        raise RelayError(400, "Formulaire audio invalide.") from None
    if message.get_content_type() != "multipart/form-data" or not message.is_multipart() or message.defects:
        raise RelayError(400, "Formulaire audio invalide.")
    fields = {}
    for part in message.iter_parts():
        name = part.get_param("name", header="content-disposition")
        if (
            part.is_multipart()
            or part.get_content_disposition() != "form-data"
            or name not in ("file", "language", "prompt")
            or name in fields
            or part.get("Content-Transfer-Encoding") is not None
            or part.defects
        ):
            raise RelayError(400, "Formulaire audio invalide.")
        fields[name] = part
    if "language" in fields and fields["language"].get_payload(decode=True) != b"fr":
        raise RelayError(400, "Le relais pilote accepte uniquement le français.")
    part = fields.get("file")
    if part is None:
        raise RelayError(400, "Extrait audio manquant.")
    demuxer = DEMUXERS.get(part.get_content_type())
    if demuxer is None:
        raise RelayError(415, "Format audio non pris en charge.")
    audio = part.get_payload(decode=True)
    if not audio:
        raise RelayError(400, "Extrait audio vide.")
    prompt = None
    if "prompt" in fields:
        raw = fields["prompt"].get_payload(decode=True)
        try:
            if not raw or len(raw) > MAX_PROMPT_BYTES:
                raise ValueError
            prompt = raw.decode("utf-8").strip(" ")
            if not prompt or not prompt.isprintable():
                raise ValueError
        except ValueError:
            raise RelayError(400, "Contexte de dictée invalide.") from None
    return demuxer, audio, prompt


def normalize(demuxer, audio):
    """Decode bounded browser formats, using only stdin/stdout, and build a seekable WAV in memory."""
    try:
        pcm = subprocess.run(
            [
                "ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error",
                "-protocol_whitelist", "pipe", "-max_alloc", "33554432",
                "-threads", "1", "-f", demuxer, "-i", "pipe:0",
                "-map", "0:a:0", "-vn", "-sn", "-dn", "-t", str(MAX_SECONDS + 1),
                "-ar", str(SAMPLE_RATE), "-ac", "1", "-f", "s16le", "pipe:1",
            ],
            input=audio, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=8, check=True,
        ).stdout
    except FileNotFoundError:
        raise RelayError(503, "FFmpeg est introuvable sur le Mac mini.") from None
    except subprocess.TimeoutExpired:
        raise RelayError(504, "La lecture audio a dépassé le délai.") from None
    except subprocess.CalledProcessError:
        raise RelayError(422, "Extrait audio illisible.") from None
    if not pcm or len(pcm) % 2:
        raise RelayError(422, "Extrait audio sans piste exploitable.")
    if len(pcm) > MAX_PCM:
        raise RelayError(413, "L’extrait dépasse 30 secondes.")
    # A prompt can make the decoder invent words even for a digital silence.
    if not pcm.strip(b"\0"):
        raise RelayError(422, "Aucun son détecté. Réessayez en dictant la note.")
    output = io.BytesIO()
    with wave.open(output, "wb") as w:
        w.setparams((1, 2, SAMPLE_RATE, 0, "NONE", "not compressed"))
        w.writeframes(pcm)
    return output.getvalue()


def transcribe(whisper_port, wav, prompt=None):
    """Speak only to the loopback Whisper backend. Use fixed metadata, never user filenames."""
    boundary = "companion-" + secrets.token_hex(16)
    part = f"--{boundary}\r\nContent-Disposition: form-data; name="
    context = part + f'"prompt"\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n{prompt}\r\n' if prompt is not None else ""
    body = (
        (part + '"file"; filename="clip.wav"\r\nContent-Type: audio/wav\r\n\r\n').encode()
        + wav
        + (
            "\r\n" + part + '"language"\r\n\r\nfr\r\n'
            + part + '"response_format"\r\n\r\njson\r\n'
            + context
            + f"--{boundary}--\r\n"
        ).encode()
    )
    conn = http.client.HTTPConnection("127.0.0.1", whisper_port, timeout=35)
    try:
        conn.request("POST", "/inference", body, {"Content-Type": f"multipart/form-data; boundary={boundary}"})
        result = conn.getresponse()
        if result.status != 200:
            raise RelayError(502, "Whisper n’a pas pu transcrire l’extrait.")
        payload = result.read(MAX_REPLY + 1)
        if len(payload) > MAX_REPLY:
            raise RelayError(502, "Réponse Whisper trop volumineuse.")
    except TimeoutError:
        raise RelayError(504, "Whisper a dépassé le délai de transcription.") from None
    except (OSError, http.client.HTTPException):
        raise RelayError(502, "Whisper est inaccessible sur le Mac mini.") from None
    finally:
        conn.close()
    try:
        reply = json.loads(payload)
    except (ValueError, RecursionError):
        raise RelayError(502, "Réponse Whisper illisible.") from None
    value = reply.get("text") if isinstance(reply, dict) else None
    if not isinstance(value, str):
        raise RelayError(502, "La réponse Whisper ne contient pas de texte.")
    return value.strip()


class VoiceServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, config, address=None):
        self.config = config
        self.inference_slot = threading.BoundedSemaphore(1)
        self.connection_slots = threading.BoundedSemaphore(8)
        super().__init__(address or ("127.0.0.1", config.port), VoiceHandler)

    def get_request(self):
        request, address = super().get_request()
        request.settimeout(10)
        return request, address

    def handle_error(self, _request, _address):
        # Socket failures and client aborts must not dump request details.
        pass

    def process_request(self, request, address):
        if not self.connection_slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, address)
        except BaseException:
            self.connection_slots.release()
            raise

    def process_request_thread(self, request, address):
        try:
            super().process_request_thread(request, address)
        finally:
            self.connection_slots.release()


class VoiceHandler(BaseHTTPRequestHandler):
    def log_message(self, _format, *_args):
        pass

    def respond(self, status, payload=None):
        data = json.dumps(payload).encode() if payload is not None else b""
        self.send_response(status)
        self.send_header("Vary", "Origin, Access-Control-Request-Private-Network")
        if self.headers.get("Origin") == self.server.config.origin:
            self.send_header("Access-Control-Allow-Origin", self.server.config.origin)
            if self.command == "OPTIONS" and status == 204:
                self.send_header("Access-Control-Allow-Methods", "POST")
                self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
                if self.headers.get("Access-Control-Request-Private-Network") == "true":
                    self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if data:
            self.wfile.write(data)

    def check_origin_and_path(self):
        if self.path != ROUTE:
            raise RelayError(404, "Route inconnue.")
        origins = self.headers.get_all("Origin", [])
        if origins not in ([], [self.server.config.origin]):
            raise RelayError(403, "Origine non autorisée.")

    def do_OPTIONS(self):
        try:
            self.check_origin_and_path()
            if (
                self.headers.get("Origin") is None
                or self.headers.get("Access-Control-Request-Method") != "POST"
            ):
                raise RelayError(403, "Prérequête non autorisée.")
            self.respond(204)
        except RelayError as exc:
            self.respond(exc.status, {"error": str(exc)})

    def do_POST(self):
        try:
            self.check_origin_and_path()
            auth = self.headers.get_all("Authorization", [])
            expected = f"Bearer {self.server.config.token}".encode("ascii")
            if len(auth) != 1 or not hmac.compare_digest(auth[0].encode("latin-1"), expected):
                raise RelayError(401, "Jeton du relais vocal manquant ou incorrect.")
            lengths = self.headers.get_all("Content-Length", [])
            if (
                len(lengths) != 1
                or not re.fullmatch(r"[0-9]{1,10}", lengths[0])
                or self.headers.get("Transfer-Encoding") is not None
            ):
                raise RelayError(411, "Taille de l’extrait requise.")
            length = int(lengths[0])
            if not 0 < length <= MAX_UPLOAD:
                raise RelayError(413, "Taille de l’extrait hors limite (4 Mio).")
            if not self.server.inference_slot.acquire(blocking=False):
                raise RelayError(429, "Une transcription est déjà en cours. Réessaie dans un instant.")
            try:
                raw_type = self.headers.get("Content-Type", "")
                body = self.rfile.read(length)
                if len(body) != length:
                    raise RelayError(400, "Extrait audio incomplet.")
                demuxer, audio, prompt = read_audio(raw_type, body)
                text = transcribe(self.server.config.whisper_port, normalize(demuxer, audio), prompt)
            finally:
                self.server.inference_slot.release()
        except RelayError as exc:
            self.respond(exc.status, {"error": str(exc)})
        except TimeoutError:
            self.respond(408, {"error": "La réception audio a dépassé le délai."})
        else:
            self.respond(200, {"text": text})


def main():
    try:
        config = Config(
            os.environ.get("COMPANION_VOICE_ORIGIN", ""),
            os.environ.get("COMPANION_VOICE_TOKEN", ""),
            int(os.environ.get("COMPANION_VOICE_PORT", "8091")),
            int(os.environ.get("COMPANION_WHISPER_PORT", "8081")),
        )
    except ValueError as exc:
        # Configuration errors never print raw values (URL or bearer credential).
        detail = str(exc)
        raise SystemExit(detail if detail.startswith(("COMPANION_", "Les ports")) else "Configuration du relais invalide.") from None
    with VoiceServer(config) as server:
        print(f"Relais vocal Companion : 127.0.0.1:{config.port} (HTTPS via Caddy)", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
