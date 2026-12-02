"""Check repository Markdown links and ADR governance (stdlib only)."""
from pathlib import Path
import re
import subprocess
import sys
import unicodedata
from urllib.parse import unquote, urlsplit

ADR_NAME = re.compile(r"(\d{4})-[a-z0-9]+(?:-[a-z0-9]+)*\.md$")
SECTIONS = ("Métadonnées", "Contexte", "Alternatives envisagées", "Décision",
            "Conséquences positives", "Compromis et limites", "Garde-fous et tests", "Références")
STATUSES = ("Proposé", "Accepté", "Remplacé", "Rejeté", "Déprécié")
LINK = re.compile(r"\]\(([^)\n]+)\)")
REFERENCE = re.compile(r"^\s{0,3}\[[^\]]+\]:\s*(\S+)", re.M)
HEADING = re.compile(r"^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$", re.M)


def visible(text):
    """Ignore fenced examples; their links/headings are not documentation."""
    lines = []
    fence = None
    for line in text.splitlines():
        marker = re.match(r"^\s{0,3}(\x60{3,}|~{3,})(.*)$", line)
        if marker:
            token = marker.group(1)
            if fence is None:
                fence = token
                continue
            if token[0] == fence[0] and len(token) >= len(fence) and not marker.group(2).strip():
                fence = None
                continue
        if fence is None:
            lines.append(line)
    return "\n".join(lines)


def anchors(text):
    result = set()
    for title in HEADING.findall(visible(text)):
        slug = "".join(c for c in title.lower()
                       if unicodedata.category(c)[0] in "LN" or c in " _-").replace(" ", "-")
        candidate = slug
        number = 1
        while candidate in result:
            candidate = f"{slug}-{number}"
            number += 1
        result.add(candidate)
    return result


def destinations(text):
    body = visible(text)
    for raw in LINK.findall(body) + REFERENCE.findall(body):
        target = raw.strip()
        if not target:
            continue
        if target.startswith("<") and ">" in target:
            yield target[1:target.index(">")]
        else:
            yield target.split()[0]


def check(root, tracked):
    errors = []
    files = set(tracked)
    docs = {p: (root / p).read_text(encoding="utf-8") for p in sorted(files)
            if p.lower().endswith(".md") and (root / p).is_file()}
    for path, body in docs.items():
        for target in destinations(body):
            url = urlsplit(target)
            if url.scheme or url.netloc or target.startswith("//"):
                continue
            raw_path = unquote(url.path)
            resolved = (root / path).parent / raw_path if raw_path else root / path
            try:
                local = resolved.resolve().relative_to(root.resolve()).as_posix()
            except ValueError:
                errors.append(f"{path}: lien hors dépôt: {target}")
                continue
            if local != "." and local not in files and not any(p.startswith(local + "/") for p in files):
                errors.append(f"{path}: lien absent: {target}")
            elif url.fragment and local in docs and not re.fullmatch(r"L\d+(?:-L\d+)?", url.fragment):
                if unquote(url.fragment) not in anchors(docs[local]):
                    errors.append(f"{path}: ancre absente: {target}")
    root_docs = {p for p in docs if p.startswith("docs/") and p.count("/") == 1}
    for path in sorted(root_docs - {"docs/README.md", "docs/architecture.md"}):
        errors.append(f"{path}: classer le document dans un sous-répertoire")
    for path in ("docs/README.md", "docs/architecture.md", "docs/adr/README.md", "docs/adr/0000-template.md"):
        if path not in docs:
            errors.append(f"{path}: document obligatoire absent")
    seen = set()
    index = docs.get("docs/adr/README.md", "")
    indexed = set(destinations(index))
    for path, body in docs.items():
        if not path.startswith("docs/adr/"):
            continue
        name = Path(path).name
        if name == "README.md":
            continue
        if name == "0000-template.md":
            continue
        match = ADR_NAME.fullmatch(name)
        if not match or match[1] == "0000" or path.count("/") != 2:
            errors.append(f"{path}: nom ADR invalide")
            continue
        number = match[1]
        if number in seen:
            errors.append(f"{path}: numéro ADR dupliqué {number}")
        seen.add(number)
        clean = visible(body)
        if not re.match(rf"# ADR-{number}\s+—\s+\S", clean):
            errors.append(f"{path}: titre ADR incohérent")
        sections = re.findall(r"^## (.+)$", clean, re.M)
        for section in SECTIONS:
            if sections.count(section) != 1:
                errors.append(f"{path}: section obligatoire absente ou répétée: {section}")
        meta = re.search(r"^## Métadonnées\n(.*?)(?=^## |\Z)", clean, re.M | re.S)
        status = re.findall(r"^- Statut : (.+)$", meta[1], re.M) if meta else []
        if len(status) != 1 or status[0] not in STATUSES:
            errors.append(f"{path}: statut ADR invalide")
        if not meta or not re.search(r"^- Date(?: de formalisation)? : \d{4}-\d{2}-\d{2}$", meta[1], re.M):
            errors.append(f"{path}: date ADR absente")
        if name not in indexed:
            errors.append(f"{path}: ADR absent de l’index")
    return errors


def main():
    root = Path(__file__).resolve().parents[1]
    tracked = subprocess.check_output(["git", "ls-files", "-z"], cwd=root).decode().split("\0")
    errors = check(root, [p for p in tracked if p])
    if errors:
        print("\n".join(errors), file=sys.stderr)
        return 1
    print("Documentation : liens relatifs et registre ADR conformes.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
