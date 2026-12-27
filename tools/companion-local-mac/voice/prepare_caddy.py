"""Insert only the HTTPS audio route in a copy of the active Caddy configuration."""
import json
import re
import sys
from pathlib import Path

VOICE_PATH = "/v1/audio/transcriptions"


def all_routes(value):
    if isinstance(value, dict):
        if "match" in value and "handle" in value:
            yield value
        for child in value.values():
            yield from all_routes(child)
    elif isinstance(value, list):
        for child in value:
            yield from all_routes(child)


def adapt(config, host, port, relay_port):
    if not re.fullmatch(r"[a-z0-9][a-z0-9.-]{0,251}[a-z0-9]", host, re.I):
        raise ValueError("Nom d’hôte HTTPS invalide.")
    if not (1024 <= port <= 65535 and 1024 <= relay_port <= 65535 and port != relay_port):
        raise ValueError("Ports invalides.")
    if config.get("admin", {}).get("disabled") is not True:
        raise ValueError("Le Caddyfile doit garder « admin off », comme le lanceur d’origine.")
    servers = config.get("apps", {}).get("http", {}).get("servers", {})
    candidates = []
    for server in servers.values():
        listens = any(s.rsplit(":", 1)[-1] == str(port) for s in server.get("listen", []))
        matches_host = any(host.lower() in [h.lower() for h in m.get("host", [])]
                           for route in server.get("routes", []) for m in route.get("match", []))
        if listens and matches_host:
            candidates.append(server)
    policies = config.get("apps", {}).get("tls", {}).get("automation", {}).get("policies", [])
    managed_local_tls = any(host.lower() in [h.lower() for h in policy.get("subjects", [])]
                            and any(issuer.get("module") == "internal" for issuer in policy.get("issuers", []))
                            for policy in policies)
    if len(candidates) != 1 or not (managed_local_tls or candidates[0].get("tls_connection_policies")):
        raise ValueError("Impossible d’identifier un unique site HTTPS existant pour ce nom et ce port.")
    server = candidates[0]
    if any(VOICE_PATH in m.get("path", []) for r in all_routes(server) for m in r.get("match", [])):
        raise ValueError("Ce site contient déjà une route audio dédiée. Aucune route n’a été remplacée.")
    server["routes"].insert(0, {
        "match": [{"host": [host.lower()], "path": [VOICE_PATH]}],
        "handle": [
            {"handler": "vars", "log_skip": True},
            {"handler": "reverse_proxy", "upstreams": [{"dial": f"127.0.0.1:{relay_port}"}]},
        ],
        "terminal": True,
    })
    authorities = config["apps"].setdefault("pki", {}).setdefault("certificate_authorities", {})
    authorities.setdefault("local", {})
    for authority in authorities.values():
        authority["install_trust"] = False
    return config


if __name__ == "__main__":
    raw, output, host, port, relay_port = sys.argv[1:]
    try:
        config = json.loads(Path(raw).read_text(encoding="utf-8"))
        result = adapt(config, host, int(port), int(relay_port))
        Path(output).write_text(json.dumps(result), encoding="utf-8")
    except (ValueError, KeyError, TypeError, AttributeError) as err:
        print("Configuration inchangée : " + str(err), file=sys.stderr)
        sys.exit(1)
