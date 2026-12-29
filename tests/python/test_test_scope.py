"""Functional selection contracts, independent of GitHub Actions."""
import importlib.util
import json
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('test_scope_script', Path(__file__).resolve().parents[2] / 'scripts/ci_scope.py')
scope = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scope)


class TestScope(unittest.TestCase):
    def test_dependency_changes_require_full_suite(self):
        for path in ("package.json", "package-lock.json", "eslint.config.mjs", ".github/dependabot.yml"):
            with self.subTest(path=path):
                self.assertTrue(scope.build_plan([path], self.owners)["full"])

    def setUp(self):
        self.shared = 'tests/e2e/application-theme.spec.ts'
        self.correction = 'tests/e2e/gradebook.spec.ts'
        self.radar = 'tests/e2e/radar-saved-configuration.spec.ts'
        self.engine = 'tests/domain/engine.test.ts'
        self.contract = 'tests/e2e/radar-promotion.spec.ts'
        self.owners = scope.owners_by_path({
            'shared': [self.shared], 'correction': [self.correction, self.contract],
            'evaluation': [self.radar, self.contract], 'ai-engine': [self.engine],
        })

    def test_correction_includes_shared_but_not_radar_or_engine(self):
        plan = scope.build_plan(['src/correction/ui/Gradebook.tsx'], self.owners)
        self.assertEqual(plan['contexts'], ['correction', 'shared'])
        self.assertEqual(plan['files']['e2e'], [self.shared, self.correction, self.contract])
        self.assertEqual(plan['files']['unit'], [])
        self.assertFalse(plan['full'])

    def test_app_alone_runs_all_contexts_including_gradebook_and_dictation(self):
        manifest = json.loads((scope.ROOT / scope.MANIFEST_PATH).read_text())
        plan = scope.build_plan(['src/shell/ui/App.tsx'], scope.owners_by_path(manifest))
        self.assertTrue(plan['full'])
        self.assertEqual(set(plan['contexts']), scope.CONTEXTS)
        self.assertIn(self.correction, plan['files']['e2e'])
        self.assertIn('tests/e2e/voice-notebook.spec.ts', plan['files']['e2e'])
        self.assertIn('tests/ui/Gradebook.test.tsx', plan['files']['unit'])

    def test_shared_only_does_not_run_business_contexts(self):
        plan = scope.build_plan(['src/shared/ui/Button.tsx'], self.owners)
        self.assertEqual(plan['contexts'], ['shared'])
        self.assertEqual(plan['files']['e2e'], [self.shared])

    def test_mixed_pr_only_runs_changed_contexts_and_shared(self):
        plan = scope.build_plan(['src/evaluation/domain/campaign.ts', 'src/ai-engine/public.ts'], self.owners)
        self.assertEqual(plan['contexts'], ['ai-engine', 'evaluation', 'shared'])
        self.assertNotIn(self.correction, plan['files']['e2e'])
        self.assertEqual(plan['files']['e2e'], [self.shared, self.contract, self.radar])
        self.assertEqual(plan['files']['unit'], [self.engine])

    def test_native_service_changes_are_shared_not_all_frontend_contexts(self):
        for path in ("services/scan-server/src/main.rs",
                     "tools/companion-local-mac/ServiceCore.swift",
                     "tools/companion-desktop-mac/DesktopApp.swift",
                     "tools/companion-desktop-poc/macos/ScanPayload.swift"):
            with self.subTest(path=path):
                plan = scope.build_plan([path], self.owners)
                self.assertEqual(plan["contexts"], ["shared"])
                self.assertFalse(plan["full"])

    def test_changed_test_counts_as_its_context(self):
        plan = scope.build_plan([self.radar], self.owners)
        self.assertEqual(plan['contexts'], ['evaluation', 'shared'])

    def test_deleted_test_uses_previous_ownership(self):
        old = 'tests/e2e/old.spec.ts'
        plan = scope.build_plan([scope.MANIFEST_PATH, old], self.owners, {old: {'correction'}})
        self.assertEqual(plan['contexts'], ['correction', 'shared'])
        self.assertNotIn(old, plan['files']['e2e'])

    def test_full_when_non_isolated_or_manual(self):
        self.assertTrue(scope.build_plan(['.github/workflows/tests.yml'], self.owners)['full'])
        self.assertTrue(scope.build_plan(['package-lock.json'], self.owners)['full'])
        self.assertTrue(scope.build_plan([], self.owners, full_reason='manual')['full'])

    def test_refuses_untagged_test_instead_of_skipping_it(self):
        with self.assertRaisesRegex(ValueError, 'Test sans contexte'):
            scope.verify_registry([*self.owners, 'tests/e2e/unmapped.spec.ts'], self.owners)

    def test_refuses_stale_registry_entry(self):
        with self.assertRaisesRegex(ValueError, 'introuvable'):
            scope.verify_registry(set(self.owners) - {self.radar}, self.owners)
