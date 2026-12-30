"""Start the installed Homebrew whisper.cpp; optionally check/upgrade just that formula."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import tempfile
import time
from http.client import HTTPConnection, HTTPException

FORMULA = "whisper.cpp"
STATE = "whisper-version.json"
CHECK_TIMEOUT = 45
UPGRADE_TIMEOUT = 180
READY_TIMEOUT = 75
ACTIVE_PROCESS = None
# Official whisper.cpp model pointers: immutable revision, byte count and SHA-256.
MODELS = {
    "small": ("fb5ed9369c26eaf08392504d8446da431e0fffb9", 487601967, "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b"),
    "medium": ("80da2d8bfee42b0e836fc3a9890373e5defc00a6", 1533763059, "6c14d5adee5f86394037b4e4e8b59f1673b6cee10e3cf0b11bbdbee79c156208"),
    "large-v3-turbo": ("98aa99a0a9db05ae2342309f5096248665f7cba3", 1624555275, "1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69"),
    "large-v3": ("362722b3fdcd2300b58a8286933ead1c48619667", 3095033483, "64d182b440b98d5203c4f9bd541544d84c605196c4f7b845dfa11fb23594d1e2"),
}
DOWNLOAD_TIMEOUT = 1200
BREW_ENV = {
    "HOMEBREW_NO_AUTO_UPDATE": "1",
    "HOMEBREW_NO_INSTALL_CLEANUP": "1",
    "HOMEBREW_NO_AUTOREMOVE": "1",
    "HOMEBREW_NO_INSTALLED_DEPENDENTS_CHECK": "1",
    "HOMEBREW_NO_SUDO": "1",
}


def announce(stage, message):
    # Only controlled status strings, never raw brew output or user data.
    print(f"WHISPER_UPDATE:{stage}:{message}", flush=True)


def stop_process(process):
    if process.poll() is not None:
        return
    try:
        os.killpg(process.pid, signal.SIGTERM)
        process.wait(timeout=3)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        process.wait()
    except ProcessLookupError:
        pass


def verified_model(path, size, digest):
    try:
        if path.is_symlink() or not path.is_file() or path.stat().st_size != size:
            return False
        hasher = hashlib.sha256()
        with path.open("rb") as model:
            for chunk in iter(lambda: model.read(1024 * 1024), b""):
                hasher.update(chunk)
        return hasher.hexdigest() == digest
    except OSError:
        return False


def download_model(url, target, size):
    global ACTIVE_PROCESS
    process = subprocess.Popen(
        ["/usr/bin/curl", "--proto", "=https", "--proto-redir", "=https",
         "--fail", "--location", "--silent", "--show-error", "--retry", "2",
         "--connect-timeout", "10", "--max-time", str(DOWNLOAD_TIMEOUT),
         "--max-filesize", str(size), "--output", str(target), url],
        stdin=subprocess.DEVNULL, start_new_session=True,
    )
    ACTIVE_PROCESS = process
    try:
        return process.wait(timeout=DOWNLOAD_TIMEOUT + 10) == 0
    except subprocess.TimeoutExpired:
        return False
    finally:
        stop_process(process)
        ACTIVE_PROCESS = None


def prepare_model(directory, model_id, download=download_model, disk_usage=shutil.disk_usage):
    """Select a trusted local model; only explicitly selected alternatives download."""
    if model_id not in MODELS:
        raise RuntimeError("Modèle Whisper inconnu.")
    revision, size, digest = MODELS[model_id]
    filename = f"ggml-{model_id}.bin"
    target = directory / filename
    if target.exists() or target.is_symlink():
        announce("MODEL", f"Vérification du modèle {model_id}…")
        if not verified_model(target, size, digest):
            raise RuntimeError(f"Modèle {model_id} local invalide ; fichier conservé, choisissez un autre modèle.")
        return target
    if model_id == "small":
        raise RuntimeError("Modèle Small absent. Réutilisez le programme d’installation HTTPS/Whisper.")
    if disk_usage(directory).free < size + 256 * 1024 * 1024:
        raise RuntimeError("Espace disque insuffisant pour le modèle choisi. Sélectionnez un modèle plus léger.")
    announce("MODEL", f"Téléchargement de {model_id} ({size / 1e9:.2f} Go) ; vous pouvez arrêter le service.")
    url = f"https://huggingface.co/ggerganov/whisper.cpp/resolve/{revision}/{filename}"
    with tempfile.TemporaryDirectory(prefix=".whisper-model-", dir=directory) as tmp:
        partial = Path(tmp) / filename
        if not download(url, partial, size):
            raise RuntimeError("Téléchargement interrompu. Le modèle précédent est conservé.")
        announce("MODEL", f"Contrôle d’intégrité de {model_id}…")
        if not verified_model(partial, size, digest):
            raise RuntimeError("Contrôle d’intégrité du modèle échoué. Le modèle précédent est conservé.")
        # Publish only a complete verified model, never replace any existing file.
        try:
            os.link(partial, target)
        except FileExistsError:
            if not verified_model(target, size, digest):
                raise RuntimeError("Le fichier modèle existant est invalide ; il n’a pas été écrasé.")
    return target


def brew_command(brew, args, timeout, capture=False):
    global ACTIVE_PROCESS
    env = {**os.environ, **BREW_ENV}
    process = subprocess.Popen([brew, *args], env=env, stdin=subprocess.DEVNULL,
                               stdout=subprocess.PIPE if capture else subprocess.DEVNULL,
                               stderr=subprocess.DEVNULL, start_new_session=True, text=True)
    ACTIVE_PROCESS = process
    try:
        result, _ = process.communicate(timeout=timeout)
        return process.returncode, (result or "").strip()
    except subprocess.TimeoutExpired:
        return 124, ""
    finally:
        stop_process(process)
        ACTIVE_PROCESS = None


def installed_binary(path):
    try:
        value = Path(path).resolve(strict=True)
        return value if value.is_file() and os.access(value, os.X_OK) else None
    except (OSError, RuntimeError, TypeError):
        return None


def cellar_binary(path, cellar):
    if not path or not cellar:
        return None
    value = installed_binary(path)
    if value is None:
        return None
    try:
        parts = value.relative_to(Path(cellar).resolve(strict=True)).parts
    except (OSError, RuntimeError, ValueError):
        return None
    if len(parts) != 3 or parts[1:] != ("bin", "whisper-server") or not re.fullmatch(r"[A-Za-z0-9._-]{1,80}", parts[0]):
        return None
    return value


def load_state(directory, cellar):
    try:
        with (directory / STATE).open(encoding="utf-8") as file:
            value = json.loads(file.read(4096))
        if not isinstance(value, dict):
            return None, None
        return cellar_binary(value.get("good"), cellar), cellar_binary(value.get("rejected"), cellar)
    except (OSError, ValueError):
        return None, None


def save_state(directory, good, rejected):
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=directory,
                                         prefix=".whisper-version-", delete=False) as file:
            temporary = Path(file.name)
            json.dump({"good": str(good), "rejected": str(rejected) if rejected else None}, file)
        try:
            os.replace(temporary, directory / STATE)
        finally:
            temporary.unlink(missing_ok=True)
    except OSError:
        announce("INFO", "Version active ; état de restauration non enregistré.")


def choose_binaries(directory, update, brew, server, run=brew_command, locate=shutil.which):
    """Return candidate, fallback and cellar. No formula beyond Whisper is requested."""
    current = installed_binary(server)
    if current is None:
        raise RuntimeError("Whisper n’est pas installé.")
    if not brew:
        announce("INFO", "Homebrew indisponible : version installée conservée.")
        return current, None, None
    try:
        code, root = run(brew, ["--cellar", FORMULA], 10, True)
        cellar = Path(root).resolve(strict=True) if code == 0 and root.startswith("/") else None
    except (OSError, RuntimeError):
        cellar = None
    if not cellar_binary(current, cellar):
        announce("INFO", "Whisper hors Homebrew : version installée conservée.")
        return current, None, None
    good, rejected = load_state(directory, cellar)
    fallback = good or current

    def choose_linked(candidate):
        if candidate == rejected and good and candidate != good:
            announce("INFO", "Version précédemment refusée : dernière version fonctionnelle conservée.")
            return good, None, cellar
        return candidate, fallback if candidate != fallback else None, cellar

    if not update:
        announce("INFO", "Mise à jour automatique désactivée.")
        return choose_linked(current)
    announce("CHECK", "Recherche d’une mise à jour Whisper.cpp…")
    try:
        code, _ = run(brew, ["update"], CHECK_TIMEOUT)
        if code != 0:
            announce("INFO", "Vérification indisponible : version locale conservée.")
            return choose_linked(current)
        code, outdated = run(brew, ["outdated", "--quiet", "--formula", FORMULA], 20, True)
        if code == 0 and not outdated:
            announce("INFO", "Whisper.cpp est à jour.")
            return choose_linked(current)
        if code not in (0, 1) or outdated.splitlines() != [FORMULA]:
            announce("INFO", "Version disponible non confirmée : version locale conservée.")
            return choose_linked(current)
        announce("UPGRADE", "Installation de la nouvelle version Whisper.cpp…")
        code, _ = run(brew, ["upgrade", "--formula", FORMULA], UPGRADE_TIMEOUT)
        if code != 0:
            announce("INFO", "Mise à jour interrompue : version locale précédente testée.")
            return choose_linked(current)
        candidate = cellar_binary(locate("whisper-server"), cellar)
        if candidate is None:
            announce("INFO", "Nouvelle version introuvable : version précédente testée.")
            return choose_linked(current)
        announce("INFO", "Nouvelle version installée." if candidate != current else
                 "Version installée inchangée (vérifiez si elle est épinglée).")
        return choose_linked(candidate)
    except OSError:
        announce("INFO", "Homebrew indisponible : version locale conservée.")
        return choose_linked(current)


def start_server(binary, model, port, timeout=READY_TIMEOUT):
    global ACTIVE_PROCESS
    process = None
    try:
        process = subprocess.Popen([str(binary), "--host", "127.0.0.1", "--port", str(port),
                                    "--language", "fr", "--no-timestamps", "--model", str(model)],
                                   stdin=subprocess.DEVNULL, start_new_session=True)
        ACTIVE_PROCESS = process
        end = time.monotonic() + timeout
        while time.monotonic() < end and process.poll() is None:
            try:
                connection = HTTPConnection("127.0.0.1", port, timeout=1)
                try:
                    connection.request("GET", "/health")
                    if connection.getresponse().status == 200 and process.poll() is None:
                        return process
                finally:
                    connection.close()
            except (OSError, ValueError, HTTPException):
                pass
            time.sleep(.5)
    except OSError:
        pass
    except BaseException:
        if process is not None:
            stop_process(process)
        raise
    if process is not None:
        stop_process(process)
    ACTIVE_PROCESS = None
    return None


def start_with_fallback(directory, candidate, fallback, cellar, model, port, start=start_server):
    announce("START", "Chargement et contrôle du modèle Whisper…")
    process = start(candidate, model, port)
    if process is not None:
        if cellar:
            good, rejected = load_state(directory, cellar)
            save_state(directory, candidate, rejected if candidate == good and rejected != candidate else None)
        announce("READY", f"Whisper en service · {candidate.parent.parent.name if cellar else 'version locale'}")
        return process
    if fallback:
        announce("START", "Nouvelle version indisponible ; essai de la version précédente…")
        process = start(fallback, model, port)
        if process is not None:
            save_state(directory, fallback, candidate)
            announce("READY", f"Version précédente rétablie · {fallback.parent.parent.name}")
            return process
    announce("ERROR", "Whisper ne répond pas ; vérifiez Homebrew ou choisissez un modèle plus léger.")
    return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", required=True, type=Path)
    model_group = parser.add_mutually_exclusive_group(required=True)
    model_group.add_argument("--model", type=Path)
    model_group.add_argument("--model-id", choices=MODELS)
    parser.add_argument("--port", required=True, type=int)
    parser.add_argument("--update", action="store_true")
    args = parser.parse_args()
    process = None

    def interrupted(signum, _frame):
        if ACTIVE_PROCESS is not None:
            try:
                os.killpg(ACTIVE_PROCESS.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
        raise SystemExit(128 + signum)

    signal.signal(signal.SIGTERM, interrupted)
    signal.signal(signal.SIGINT, interrupted)
    try:
        model = prepare_model(args.data, args.model_id) if args.model_id else args.model
        candidate, fallback, cellar = choose_binaries(args.data, args.update, shutil.which("brew"),
                                                     shutil.which("whisper-server"))
        process = start_with_fallback(args.data, candidate, fallback, cellar, model, args.port)
        return process.wait() if process is not None else 1
    except (OSError, RuntimeError) as error:
        announce("ERROR", "Impossible de démarrer Whisper." if isinstance(error, OSError) else str(error))
        return 1
    finally:
        if process is not None:
            stop_process(process)
        elif ACTIVE_PROCESS is not None:
            stop_process(ACTIVE_PROCESS)


if __name__ == "__main__":
    raise SystemExit(main())
