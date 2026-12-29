"""Plan GitHub test selection from changed paths, without shell interpolation."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
MANIFEST_PATH = 'scripts/test-scopes.json'
CONTEXTS = {'correction', 'evaluation', 'ai-engine', 'shared'}


def runner(path):
    if re.fullmatch(r'tests/e2e/.+\.spec\.ts', path):
        return 'e2e'
    if re.fullmatch(r'tests/python/test_[^/]+\.py', path):
        return 'python'
    if re.fullmatch(r'tests/(?!e2e/).+\.test\.tsx?', path):
        return 'unit'
    return None


def owners_by_path(manifest):
    if manifest.keys() != CONTEXTS:
        raise ValueError('Le registre doit déclarer correction, evaluation, ai-engine et shared.')
    owners = {}
    for context, paths in manifest.items():
        if not isinstance(paths, list) or not paths or len(paths) != len(set(paths)):
            raise ValueError(f'Liste de tests vide ou dupliquée : {context}')
        for path in paths:
            if not isinstance(path, str) or not runner(path):
                raise ValueError(f'Chemin de test invalide : {path}')
            owners.setdefault(path, set()).add(context)
    return owners


def verify_registry(tracked, owners):
    actual = {path for path in tracked if runner(path)}
    missing, obsolete = actual - owners.keys(), owners.keys() - actual
    messages = [*(f'Test sans contexte : {p}' for p in sorted(missing)),
                *(f'Test déclaré mais introuvable : {p}' for p in sorted(obsolete))]
    if messages:
        raise ValueError('\n'.join(messages))


def path_context(path, owners):
    # The root component wires every context, including the gradebook.
    if path == 'src/shell/ui/App.tsx':
        return None
    if path in owners:
        return owners[path]
    for name in CONTEXTS:
        if path.startswith(f'src/{name}/'):
            return {name}
    if path.startswith(('src/shell/', 'src/pwa/', 'public/', '.storybook/', 'docs/',
                        'tools/lmstudio-https-mac/', 'services/scan-server/',
                        'tools/companion-local-mac/', 'tools/companion-desktop-mac/',
                        'tools/companion-desktop-poc/')) or path in {
        MANIFEST_PATH, 'src/main.tsx', 'src/instrumentation.ts', 'index.html', 'README.md',
        'AGENTS.md', 'badges/coverage.json',
    }:
        return {'shared'}
    if path.startswith('tools/voice-relay/'):
        return {'correction'}
    # Unknown files, shared test helpers, pipeline and dependency changes cannot
    # safely be treated as a single business context.
    return None


def build_plan(changed, owners, old_owners=None, full_reason=None):
    combined_owners = {**(old_owners or {}), **owners}
    contexts = {'shared'}
    for path in changed:
        affected = path_context(path, combined_owners)
        if affected is None:
            full_reason = full_reason or f'Périmètre non isolé : {path}'
        else:
            contexts.update(affected)
    if full_reason:
        contexts = set(CONTEXTS)
    files = {kind: sorted(p for p, scopes in owners.items() if runner(p) == kind and scopes & contexts)
             for kind in ('unit', 'e2e', 'python')}
    return {'full': bool(full_reason), 'reason': full_reason, 'contexts': sorted(contexts), 'files': files}


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT, text=True)


def write_plan(args):
    with (ROOT / MANIFEST_PATH).open() as source:
        owners = owners_by_path(json.load(source))
    verify_registry(git('ls-files', '-z').split('\0'), owners)
    reason = 'Suite complète demandée manuellement.' if args.full else None
    changed, old_owners = [], {}
    if not reason:
        if not args.base or not re.fullmatch(r'[0-9a-f]{40}', args.base) or args.base == '0' * 40:
            reason = 'Révision de comparaison indisponible.'
        else:
            try:
                changed = list(filter(None, git('diff', '--name-only', '--no-renames', '-z', args.base, 'HEAD', '--').split('\0')))
                if MANIFEST_PATH in changed:
                    try:
                        old_owners = owners_by_path(json.loads(git('show', f'{args.base}:{MANIFEST_PATH}')))
                    except (subprocess.CalledProcessError, ValueError):
                        pass  # The first introduction of the registry can still validate itself.
            except subprocess.CalledProcessError:
                reason = 'Impossible de comparer les révisions : suite complète.'
    plan = build_plan(changed, owners, old_owners, reason)
    args.output.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n')
    print(f"Contextes : {', '.join(plan['contexts'])}" + (f" ({plan['reason']})" if plan['reason'] else ''))
    for kind, paths in plan['files'].items():
        print(f'{kind}: {len(paths)} fichiers')
    if 'GITHUB_STEP_SUMMARY' in os.environ:
        with open(os.environ['GITHUB_STEP_SUMMARY'], 'a', encoding='utf-8') as summary:
            summary.write('### Périmètre des tests\n\n')
            summary.write(', '.join(plan['contexts']) + '\n\n')
            if plan['reason']:
                summary.write(plan['reason'] + '\n\n')
            for kind, paths in plan['files'].items():
                summary.write(f'- {kind}: {len(paths)} fichiers\n')
    if 'GITHUB_OUTPUT' in os.environ:
        with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as output:
            output.write(f"full={str(plan['full']).lower()}\ne2e={str(bool(plan['files']['e2e'])).lower()}\n")
    return 0


def run_tests(args):
    plan = json.loads(args.plan.read_text())
    kind = args.runner
    paths = plan['files'][kind]
    if not paths:
        print(f'Aucun test {kind} dans ce périmètre.')
        return 0
    if kind == 'unit':
        commands = [['npm', 'test', '--', *paths]]
    elif kind == 'e2e':
        # Playwright's positional filters are regexes. Match the exact path.
        commands = [['npm', 'run', 'test:e2e', '--', *[re.escape(path) + '$' for path in paths]]]
    else:
        commands = [[sys.executable, '-m', 'unittest', 'discover', '-s', 'tests/python', '-p', Path(path).name] for path in paths]
    for command in commands:
        result = subprocess.run(command, cwd=ROOT, check=False)
        if result.returncode:
            return result.returncode
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    plan = commands.add_parser('plan')
    plan.add_argument('--base')
    plan.add_argument('--output', type=Path, required=True)
    plan.add_argument('--full', action='store_true')
    run = commands.add_parser('run')
    run.add_argument('runner', choices=('unit', 'e2e', 'python'))
    run.add_argument('--plan', type=Path, required=True)
    args = parser.parse_args()
    try:
        return write_plan(args) if args.command == 'plan' else run_tests(args)
    except ValueError as error:
        print(error, file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
