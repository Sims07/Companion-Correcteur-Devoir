"""Select costly native and real-relay checks from the components that changed.

Ordinary unit/browser tests keep their existing bounded-context + shared plan.
This planner governs only the extra native/archive and real HTTPS suites.
"""
import argparse
import os
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FLAGS = ("rust", "scan_native", "scan_transport", "desktop", "scan_release")
PLANNER = "scripts/native_ci_scope.py"
SCAN_WORKFLOW = ".github/workflows/scan-server.yml"
DESKTOP_WORKFLOW = ".github/workflows/desktop-macos.yml"

# These are direct asset/contract dependencies, not every file in src/.
# A shared change to the entry point, design system or dependencies can affect
# the real browser/native bridge, so retain those integration checks.
WEB_SHARED = (
    "package.json", "package-lock.json", "index.html", "vite.config.ts",
    "tsconfig.json", "src/main.tsx", "src/shell/ui/App.tsx",
    "src/shared/ui/design-system/**", "src/shared/ui/styles.css", "public/icons/icon-192.png",
)
SCAN_UI = (
    "src/evaluation/ports/scanBatch.ts",
    "src/evaluation/ports/scanRelay.ts",
    "src/evaluation/adapters/scan/**",
    "src/evaluation/ui/ScanRelayContext.tsx",
    "src/evaluation/ui/components/LocalScanProbe.tsx",
    "src/shell/ui/scan/**",
    "src/shell/ui/assignments/AssignmentOverview.tsx",
    "src/correction/ui/components/TeacherCopyIntake.tsx",
    "tests/e2e/scan-relay.spec.ts",
    "services/scan-server/test-browser.sh",
    "tests/e2e/helpers/teacher-workspace.ts",
    "tests/e2e/helpers/evaluation-models.ts",
    "playwright.config.ts",
)
DESKTOP_BRIDGE = (
    "tools/companion-desktop-mac/**",
    "tools/companion-desktop-poc/macos/ScanPayload.swift",
    "tests/native/productionScanBridge.test.ts",
    "src/shell/ui/scan/nativeScanBridge.ts",
    "src/shell/ui/scan/NativeCopyImport.tsx",
    "tests/e2e/continuity-scan-probe.spec.ts",
    "src/shell/ui/scan/PhoneImportChoices.tsx",
    "src/shell/ui/assignments/AssignmentOverview.tsx",
    "src/correction/ui/components/TeacherCopyIntake.tsx",
    "src/shell/ui/workspaceBindings.ts",
)
RUST = ("services/scan-server/**",)
TRANSPORT_HARNESS = "services/scan-server/test-browser.sh"
PACKAGE_ONLY = ("services/scan-server/macos/**", "services/scan-server/README.md")
NATIVE_ONLY_WEB = ("src/shell/ui/scan/nativeScanBridge.ts", "src/shell/ui/scan/NativeCopyImport.tsx")
NATIVE_BUNDLE = (
    "tools/companion-local-mac/**", "tools/voice-relay/relay.py",
    "public/icons/icon-192.png",
)


def matches(path, patterns):
    return any(path.startswith(pattern[:-2]) if pattern.endswith("/**")
               else path == pattern for pattern in patterns)


def plan(changed, full=False):
    changed = tuple(changed)
    if full:
        return dict.fromkeys(FLAGS, True)
    rust_changed = any(matches(path, RUST) and path != TRANSPORT_HARNESS
                       and not matches(path, PACKAGE_ONLY) for path in changed)
    native_changed = rust_changed or any(matches(path, NATIVE_BUNDLE + PACKAGE_ONLY) for path in changed)
    scan_ci = PLANNER in changed or SCAN_WORKFLOW in changed
    rust = rust_changed or scan_ci
    return {
        "rust": rust,
        "scan_native": native_changed or scan_ci,
        "scan_transport": rust or any(
            matches(path, SCAN_UI + WEB_SHARED) and not matches(path, NATIVE_ONLY_WEB)
            for path in changed),
        "desktop": PLANNER in changed or DESKTOP_WORKFLOW in changed or any(
            matches(path, DESKTOP_BRIDGE + WEB_SHARED) for path in changed),
        "scan_release": native_changed,
    }


def changed_paths(base):
    if not base or not re.fullmatch(r"[0-9a-f]{40}", base) or base == "0" * 40:
        return None
    try:
        # --no-renames captures both sides of deletions/moves.
        result = subprocess.check_output(
            ["git", "diff", "--name-only", "--no-renames", "-z", base, "HEAD", "--"],
            cwd=ROOT, text=True,
        )
        return list(filter(None, result.split("\0")))
    except subprocess.CalledProcessError:
        return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base")
    parser.add_argument("--full", action="store_true")
    args = parser.parse_args()
    changed = None if args.full else changed_paths(args.base)
    flags = plan(changed or [], full=changed is None)
    if changed is None:
        print("Comparaison indisponible ou suite native complète demandée.")
    lines = [f"{key}={str(value).lower()}" for key, value in flags.items()]
    print("\n".join(lines))
    if "GITHUB_OUTPUT" in os.environ:
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
            output.write("\n".join(lines) + "\n")
    if "GITHUB_STEP_SUMMARY" in os.environ:
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as summary:
            summary.write("### Périmètre des tests natifs et du relais\n\n")
            summary.write("\n".join(f"- {line}" for line in lines) + "\n")


if __name__ == "__main__":
    main()
