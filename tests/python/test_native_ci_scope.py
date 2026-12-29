"""Regression cases for native CI routing and fallback."""
import importlib.util
from pathlib import Path
import subprocess
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location(
    "native_ci_scope", Path(__file__).resolve().parents[2] / "scripts/native_ci_scope.py")
scope = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scope)


class NativeScope(unittest.TestCase):
    def assert_flags(self, changed, **enabled):
        self.assertEqual(scope.plan(changed), {
            key: enabled.get(key, False) for key in scope.FLAGS
        })

    def test_mobile_qwen_pull_request_runs_no_native_or_real_relay_tests(self):
        # The exact categories of files from PR #815, which previously queued macOS.
        self.assert_flags([
            "docs/adr/0040-local-json-probe.md", "docs/adr/README.md",
            "scripts/test-scopes.json", "src/evaluation/domain/localJsonProbe.ts",
            "src/evaluation/ui/components/LocalJsonProbe.tsx",
            "src/evaluation/ui/components/localJson.worker.ts",
            "src/shell/ui/laboratory/LaboratoryConfiguration.tsx",
            "tests/e2e/local-json-probe.spec.ts", "tests/localJsonProbe.test.ts",
        ])

    def test_unrelated_correction_and_whisper_tests_do_not_run_native_jobs(self):
        self.assert_flags([
            "src/correction/domain/gradebook.ts",
            "src/evaluation/ui/components/LocalWhisperProbe.tsx",
            "tests/e2e/local-whisper-probe.spec.ts",
        ])

    def test_rust_change_keeps_rust_tests_native_package_and_https(self):
        for path in ("services/scan-server/src/main.rs", "services/scan-server/Cargo.lock"):
            with self.subTest(path=path):
                self.assert_flags([path], rust=True, scan_native=True,
                                  scan_transport=True, scan_release=True)

    def test_relay_browser_contract_runs_transport_but_not_native_or_rust_units(self):
        for path in ("src/evaluation/ports/scanRelay.ts",
                     "src/shell/ui/scan/PhoneCopyImport.tsx",
                     "tests/e2e/scan-relay.spec.ts", scope.TRANSPORT_HARNESS):
            with self.subTest(path=path):
                self.assert_flags([path], scan_transport=True)

    def test_desktop_bridge_is_not_rust_relay(self):
        for path in ("src/shell/ui/scan/nativeScanBridge.ts",
                     "src/shell/ui/scan/NativeCopyImport.tsx",
                     "tools/companion-desktop-poc/macos/ScanPayload.swift",
                     "tools/companion-desktop-mac/DesktopApp.swift",
                     "tests/native/productionScanBridge.test.ts"):
            with self.subTest(path=path):
                self.assert_flags([path], desktop=True)

    def test_two_import_paths_shared_contracts_keep_both_integration_checks(self):
        for path in ("src/shell/ui/assignments/AssignmentOverview.tsx",
                     "src/shell/ui/scan/PhoneImportChoices.tsx",
                     "src/shared/ui/design-system/tokens.css", "package-lock.json"):
            with self.subTest(path=path):
                self.assert_flags([path], scan_transport=True, desktop=True)

    def test_control_center_and_bundled_whisper_require_native_build_only(self):
        for path in ("tools/companion-local-mac/ServiceCore.swift", "tools/companion-local-mac/voice/whisper_update.py", "tools/voice-relay/relay.py",
                     "services/scan-server/macos/Demarrer-Companion-Scan.command",
                     "services/scan-server/README.md"):
            with self.subTest(path=path):
                self.assert_flags([path], scan_native=True, scan_release=True)

    def test_icon_is_a_real_native_asset(self):
        self.assert_flags(["public/icons/icon-192.png"], scan_native=True,
                          scan_transport=True, desktop=True, scan_release=True)

    def test_ci_changes_reverify_checks_without_native_release(self):
        self.assert_flags([scope.SCAN_WORKFLOW], rust=True, scan_native=True, scan_transport=True)
        self.assert_flags([scope.DESKTOP_WORKFLOW], desktop=True)
        self.assert_flags([scope.PLANNER], rust=True, scan_native=True, scan_transport=True, desktop=True)

    def test_mixed_change_unions_permissions(self):
        self.assert_flags(["services/scan-server/src/lib.rs", "tools/companion-desktop-mac/DesktopApp.swift"],
                          rust=True, scan_native=True, scan_transport=True, desktop=True, scan_release=True)

    def test_full_fallback(self):
        self.assertEqual(scope.plan([], full=True), dict.fromkeys(scope.FLAGS, True))
        self.assertIsNone(scope.changed_paths(None))
        self.assertIsNone(scope.changed_paths("0" * 40))
        with patch.object(scope.subprocess, "check_output",
                          side_effect=subprocess.CalledProcessError(1, ["git"])):
            self.assertIsNone(scope.changed_paths("a" * 40))

    def test_changed_files_include_deletions_and_moves(self):
        with patch.object(scope.subprocess, "check_output", return_value="services/scan-server/src/old.rs\0src/evaluation/new.ts\0") as git:
            self.assertEqual(scope.changed_paths("b" * 40), [
                "services/scan-server/src/old.rs", "src/evaluation/new.ts",
            ])
            self.assertIn("--no-renames", git.call_args.args[0])


if __name__ == "__main__":
    unittest.main()
