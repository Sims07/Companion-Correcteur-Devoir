import hashlib
import importlib.util
import os
import socket
import sys
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

SOURCE = Path(os.environ.get("COMPANION_WHISPER_UPDATE_SCRIPT", Path(__file__).resolve().parents[2] / "tools/companion-local-mac/voice/whisper_update.py"))
spec = importlib.util.spec_from_file_location("whisper_update", SOURCE)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class UpdateTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        self.cellar = self.root / "Cellar" / "whisper.cpp"
        self.data = self.root / "data"
        self.data.mkdir()
        self.old = self.make_binary("1.8.1")
        self.new = self.make_binary("1.8.2")

    def make_binary(self, version):
        binary = self.cellar / version / "bin" / "whisper-server"
        binary.parent.mkdir(parents=True)
        binary.write_text("#!/bin/sh\nexit 0\n")
        binary.chmod(0o700)
        return binary.resolve()

    def plan(self, outcomes, update=True, current=None, linked=None):
        calls = []
        def run(brew, args, timeout, capture=False):
            calls.append(args)
            return outcomes[tuple(args)]
        result = module.choose_binaries(self.data, update, "/trusted/brew", str(current or self.old), run=run,
                                       locate=lambda _: str(linked or self.new))
        return result, calls

    def base(self):
        return {("--cellar", "whisper.cpp"): (0, str(self.cellar))}

    def test_model_catalogue_pinned_and_invalid_selection_rejected(self):
        self.assertEqual(set(module.MODELS), {"small", "medium", "large-v3-turbo", "large-v3"})
        self.assertEqual(module.MODELS["medium"][1], 1533763059)
        for revision, size, digest in module.MODELS.values():
            self.assertRegex(revision, r"^[0-9a-f]{40}$")
            self.assertRegex(digest, r"^[0-9a-f]{64}$")
            self.assertGreater(size, 400_000_000)
        with self.assertRaises(RuntimeError):
            module.prepare_model(self.data, "../unknown")
        with self.assertRaises(RuntimeError):
            module.prepare_model(self.data, "small", download=Mock(side_effect=AssertionError))

    def test_verified_model_download_cache_and_small_preserved(self):
        content = b"synthetic medium"
        original = self.data / "ggml-small.bin"
        original.write_bytes(b"small existing")
        digest = hashlib.sha256(content).hexdigest()
        def download(url, path, size):
            self.assertTrue(url.endswith("/" + "a"*40 + "/ggml-medium.bin"))
            self.assertEqual(size, len(content))
            path.write_bytes(content)
            return True
        with patch.dict(module.MODELS, {"medium": ("a"*40, len(content), digest)}):
            model = module.prepare_model(self.data, "medium", download=download)
            self.assertEqual(model.read_bytes(), content)
            cached = module.prepare_model(self.data, "medium", download=Mock(side_effect=AssertionError))
            self.assertEqual(model, cached)
        self.assertEqual(original.read_bytes(), b"small existing")
        self.assertEqual(list(self.data.glob(".whisper-model-*")), [])

    def test_disk_corrupt_download_and_interruption_preserve_other_models(self):
        content = b"synthetic model"
        original = self.data / "ggml-small.bin"
        original.write_bytes(b"small")
        digest = hashlib.sha256(content).hexdigest()
        target = self.data / "ggml-medium.bin"
        def corrupt(url, path, size):
            path.write_bytes(b"x" * size)
            return True
        def interrupted(url, path, size):
            path.write_bytes(b"partial")
            raise SystemExit(143)
        with patch.dict(module.MODELS, {"medium": ("a"*40, len(content), digest)}):
            with self.assertRaisesRegex(RuntimeError, "Espace disque"):
                module.prepare_model(self.data, "medium", download=Mock(side_effect=AssertionError),
                                     disk_usage=lambda _: Mock(free=0))
            with self.assertRaisesRegex(RuntimeError, "intégrité"):
                module.prepare_model(self.data, "medium", download=corrupt)
            with self.assertRaisesRegex(RuntimeError, "interrompu"):
                module.prepare_model(self.data, "medium", download=Mock(return_value=False))
            with self.assertRaises(SystemExit):
                module.prepare_model(self.data, "medium", download=interrupted)
            self.assertFalse(target.exists())
            self.assertEqual(list(self.data.glob(".whisper-model-*")), [])
            target.write_bytes(b"corrupt")
            with self.assertRaisesRegex(RuntimeError, "invalide"):
                module.prepare_model(self.data, "medium", download=Mock(side_effect=AssertionError))
            self.assertEqual(target.read_bytes(), b"corrupt")
        self.assertEqual(original.read_bytes(), b"small")

    def test_main_starts_selected_model_with_existing_engine_supervisor(self):
        path = self.data / "ggml-medium.bin"
        process = Mock()
        process.wait.return_value = 0
        with patch.object(sys, "argv", ["whisper_update.py", "--data", str(self.data),
                                       "--model-id", "medium", "--port", "8081"]), \
                patch.object(module, "prepare_model", return_value=path) as prepare, \
                patch.object(module, "choose_binaries", return_value=(self.old, None, self.cellar)), \
                patch.object(module, "start_with_fallback", return_value=process) as start, \
                patch.object(module, "stop_process"), patch.object(module.signal, "signal"):
            self.assertEqual(module.main(), 0)
            prepare.assert_called_once_with(self.data, "medium")
            start.assert_called_once_with(self.data, self.old, None, self.cellar, path, 8081)

    def test_only_named_formula_is_upgraded_and_previous_binary_retained(self):
        outcomes = {**self.base(), ("update",): (0, ""),
                    ("outdated","--quiet","--formula","whisper.cpp"): (1,"whisper.cpp"),
                    ("upgrade","--formula","whisper.cpp"): (0,"")}
        result, calls = self.plan(outcomes)
        self.assertEqual(result, (self.new, self.old, self.cellar))
        self.assertEqual(calls, [list(key) for key in outcomes])
        self.assertTrue(self.old.exists())

    def test_offline_current_and_disabled_start_without_upgrade(self):
        for outcomes, update in [
            ({**self.base(), ("update",): (124, "")}, True),
            ({**self.base(), ("update",): (0, ""), ("outdated","--quiet","--formula","whisper.cpp"):(0,"")}, True),
            (self.base(), False),
        ]:
            result, calls = self.plan(outcomes, update)
            self.assertEqual(result[0], self.old)
            self.assertFalse(any(c[0] == "upgrade" for c in calls))

    def test_external_binary_and_untrusted_state_are_not_used_for_upgrade(self):
        outside = self.root / "whisper-server"
        outside.write_text("test")
        outside.chmod(0o700)
        result, calls = self.plan(self.base(), current=outside)
        self.assertEqual(result, (outside, None, None))
        self.assertEqual(calls, [["--cellar","whisper.cpp"]])
        (self.data / module.STATE).write_text('{"good": "' + str(outside) + '", "rejected": null}')
        self.assertEqual(module.load_state(self.data, self.cellar), (None,None))

    def test_cellar_alias_resolves_like_macos_var_private_var(self):
        # macOS temporary paths often use /var while resolve() yields /private/var.
        alias = self.root / "cellar-alias"
        alias.symlink_to(self.cellar, target_is_directory=True)
        module.save_state(self.data, self.old, self.new)
        self.assertEqual(module.load_state(self.data, alias), (self.old, self.new))
        self.assertEqual(module.cellar_binary(alias / "1.8.1/bin/whisper-server", alias), self.old)
        outside = self.root / "outside"
        outside.write_text("test")
        outside.chmod(0o700)
        impostor = self.cellar / "untrusted/bin/whisper-server"
        impostor.parent.mkdir(parents=True)
        impostor.symlink_to(outside)
        self.assertIsNone(module.cellar_binary(impostor, alias))

    def test_failed_upgrade_keeps_previous_binary(self):
        result, calls = self.plan({**self.base(), ("update",):(0,""),
                                   ("outdated","--quiet","--formula","whisper.cpp"):(0,"whisper.cpp"),
                                   ("upgrade","--formula","whisper.cpp"):(1,"")})
        self.assertEqual(result[0], self.old)
        self.assertIn(["upgrade","--formula","whisper.cpp"], calls)

    def test_failed_start_uses_verified_previous_binary_and_remembers_rejection(self):
        working = Mock()
        start = Mock(side_effect=[None,working])
        result = module.start_with_fallback(self.data,self.new,self.old,self.cellar,self.data/"model.bin",8081,start=start)
        self.assertIs(result,working)
        self.assertEqual([call.args[0] for call in start.call_args_list],[self.new,self.old])
        self.assertEqual(module.load_state(self.data,self.cellar),(self.old,self.new))
        result, _ = self.plan(self.base(),False,current=self.new)
        self.assertEqual(result,(self.old,None,self.cellar))
        again = module.start_with_fallback(self.data,*result,self.data/"model.bin",8081,start=Mock(return_value=working))
        self.assertIs(again,working)
        self.assertEqual(module.load_state(self.data,self.cellar),(self.old,self.new))

    def test_no_success_claim_when_both_servers_fail(self):
        start = Mock(return_value=None)
        result = module.start_with_fallback(self.data,self.new,self.old,self.cellar,self.data/"model.bin",8081,start=start)
        self.assertIsNone(result)
        self.assertEqual(start.call_count,2)
        self.assertFalse((self.data/module.STATE).exists())

    def test_real_supervision_checks_health_and_stops_the_owned_process(self):
        # No model download or Homebrew access: run a tiny synthetic local server
        # through the same executable/health path and fail the candidate first.
        self.old.write_text(f"#!{sys.executable}\n" + """from http.server import BaseHTTPRequestHandler, HTTPServer
import sys
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200 if self.path == "/health" else 404)
        self.end_headers()
    def log_message(self, *_):
        pass
HTTPServer(("127.0.0.1", int(sys.argv[sys.argv.index("--port")+1])), Handler).serve_forever()
""")
        self.new.write_text("#!/bin/sh\nexit 7\n")
        with socket.socket() as sock:
            sock.bind(("127.0.0.1",0))
            port = sock.getsockname()[1]
        def start(binary, model, passed_port):
            return module.start_server(binary, model, passed_port, timeout=5)
        process = module.start_with_fallback(self.data,self.new,self.old,self.cellar,self.data/"synthetic-model",port,start=start)
        self.assertIsNotNone(process)
        try:
            self.assertIsNone(process.poll())
            self.assertEqual(module.load_state(self.data,self.cellar),(self.old,self.new))
        finally:
            module.stop_process(process)
        self.assertIsNotNone(process.poll())

    def test_brew_options_guard_cleanup_and_do_not_use_sudo(self):
        self.assertEqual(module.BREW_ENV["HOMEBREW_NO_INSTALL_CLEANUP"],"1")
        self.assertEqual(module.BREW_ENV["HOMEBREW_NO_AUTOREMOVE"],"1")
        self.assertEqual(module.BREW_ENV["HOMEBREW_NO_SUDO"],"1")
        with patch.object(module.subprocess,"Popen") as popen:
            process = popen.return_value
            process.communicate.return_value = ("ok","")
            process.returncode = 0
            process.poll.return_value = 0
            self.assertEqual(module.brew_command("/trusted/brew",["upgrade","--formula","whisper.cpp"],1,True),(0,"ok"))
            self.assertEqual(popen.call_args.args[0],["/trusted/brew","upgrade","--formula","whisper.cpp"])
            self.assertEqual(popen.call_args.kwargs["env"]["HOMEBREW_NO_INSTALL_CLEANUP"],"1")
            self.assertTrue(popen.call_args.kwargs["start_new_session"])


if __name__ == "__main__":
    unittest.main()
