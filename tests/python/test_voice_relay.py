"""Contract coverage for the voice relay without real recordings or services."""

import contextlib
from email import policy
from email.parser import BytesParser
import http.client
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import sys
import threading
import unittest
from unittest.mock import patch
import wave


spec = importlib.util.spec_from_file_location(
    "companion_voice_relay", Path(__file__).resolve().parents[2] / "tools/voice-relay/relay.py"
)
relay = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = relay
spec.loader.exec_module(relay)

ORIGIN = "https://example.test"
TOKEN = "fixture_" + "X" * 25
TYPE = "multipart/form-data; boundary=example"
AUTH = {"Origin": ORIGIN, "Authorization": "Bearer " + TOKEN, "Content-Type": TYPE}
FILE = b'Content-Disposition: form-data; name="file"; filename="nom-personnel.webm"\r\n'
FILE += b"Content-Type: audio/webm; codecs=opus\r\n\r\n"
LANGUAGE = b'Content-Disposition: form-data; name="language"\r\n\r\n'
PROMPT = b'Content-Disposition: form-data; name="prompt"\r\n\r\n'
CONTEXT = "Dictée fictive : 2 points."


def multipart(*parts):
    return b"".join(b"--example\r\n" + p + b"\r\n" for p in parts) + b"--example--\r\n"


@contextlib.contextmanager
def serve():
    with relay.VoiceServer(relay.Config(ORIGIN, TOKEN), ("127.0.0.1", 0)) as server:
        thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.02})
        thread.start()
        try:
            yield server
        finally:
            server.shutdown()
            thread.join(timeout=3)


def request(server, method, headers, body=None, route=relay.ROUTE):
    conn = http.client.HTTPConnection(*server.server_address, timeout=3)
    try:
        conn.request(method, route, body, headers)
        response = conn.getresponse()
        return response.status, response.headers, response.read()
    finally:
        conn.close()


class VoiceRelayTest(unittest.TestCase):
    def assert_rejection(self, status, action):
        with self.assertRaises(relay.RelayError) as raised:
            action()
        self.assertEqual(status, raised.exception.status)

    def test_require_exact_https_origin_and_strong_token(self):
        for origin in ("*", "https://example.test/", "http://example.test", "https://a@example.test"):
            with self.subTest(origin=origin), self.assertRaises(ValueError):
                relay.Config(origin, TOKEN)
        with self.assertRaises(ValueError):
            relay.Config(ORIGIN, "short")

    def test_parse_browser_multipart_preserves_bytes(self):
        binary = b"\x00\x80\xff\n\r\x10"
        self.assertEqual(
            relay.read_audio(TYPE, multipart(FILE + binary, LANGUAGE + b"fr")), ("matroska", binary, None)
        )
        self.assertEqual(
            relay.read_audio(TYPE, multipart(FILE.replace(b"webm", b"mp4") + binary))[0], "mov"
        )

    def test_reject_ambiguous_multipart_unknown_type_and_non_french(self):
        for form in (
            multipart(FILE + b"x", FILE + b"y"),
            multipart(FILE + b"x", LANGUAGE + b"en"),
            multipart(FILE + b"x", PROMPT + b"x", PROMPT + b"y"),
            multipart(FILE + b"x", PROMPT + b"x" * (relay.MAX_PROMPT_BYTES + 1)),
            multipart(FILE + b"x", PROMPT + b"forbidden\r\nheader"),
            multipart(FILE + b"x", PROMPT + b"\xff"),
            b"broken",
        ):
            with self.subTest(form=form):
                self.assert_rejection(400, lambda: relay.read_audio(TYPE, form))
        self.assert_rejection(415, lambda: relay.read_audio(TYPE, multipart(FILE.replace(b"audio/webm", b"text/html") + b"<p>")))

    def test_convert_into_bounded_pcm_without_file_or_network_access(self):
        with patch.object(relay.subprocess, "run") as process:
            process.return_value.stdout = b"\x80\x04" * 100
            encoded = relay.normalize("matroska", b"fake-webm")
            self.assertIn("pipe:0", process.call_args.args[0])
            self.assertIn("pipe:1", process.call_args.args[0])
            self.assertEqual(process.call_args.kwargs["stderr"], subprocess.DEVNULL)
            with wave.open(io.BytesIO(encoded), "rb") as decoded:
                self.assertEqual((decoded.getframerate(), decoded.getnchannels(), decoded.getnframes()), (16000, 1, 100))
            process.return_value.stdout = b"\0" * (relay.MAX_PCM + 2)
            self.assert_rejection(413, lambda: relay.normalize("matroska", b"large"))
            process.side_effect = subprocess.TimeoutExpired("ffmpeg", 8)
            self.assert_rejection(504, lambda: relay.normalize("matroska", b"slow"))

    def test_digital_silence_never_reaches_whisper(self):
        with (
            serve() as server,
            patch.object(relay.subprocess, "run") as process,
            patch.object(relay, "transcribe") as whisper,
        ):
            process.return_value.stdout = b"\0" * 3200
            status, _, _ = request(server, "POST", AUTH, multipart(FILE + b"silence"))
            self.assertEqual(status, 422)
            whisper.assert_not_called()

    def test_fixed_whisper_route_language_and_grading_context(self):
        with patch.object(relay.http.client, "HTTPConnection") as factory:
            connection = factory.return_value
            response = connection.getresponse.return_value
            response.status = 200
            response.read.return_value = b'{"text":"  Question deux : trois points.  ","ignored":17}'
            self.assertEqual(relay.transcribe(8081, b"wave-sample", CONTEXT), "Question deux : trois points.")
            factory.assert_called_once_with("127.0.0.1", 8081, timeout=35)
            method, route, payload, headers = connection.request.call_args.args
            self.assertEqual((method, route), ("POST", "/inference"))
            self.assertIn(b'name="language"\r\n\r\nfr\r\n', payload)
            self.assertIn(b'filename="clip.wav"', payload)
            self.assertIn(b"wave-sample", payload)
            mime = BytesParser(policy=policy.default).parsebytes(
                f"Content-Type: {headers['Content-Type']}\r\n\r\n".encode() + payload
            )
            fields = {p.get_param("name", header="content-disposition"): p for p in mime.iter_parts()}
            self.assertEqual(set(fields), {"file", "language", "response_format", "prompt"})
            self.assertEqual(fields["prompt"].get_content(), CONTEXT)
            relay.transcribe(8081, b"wave-sample")
            self.assertNotIn(b'name="prompt"', connection.request.call_args.args[2])
            response.read.return_value = b'<error private="never returned">'
            self.assert_rejection(502, lambda: relay.transcribe(8081, b"wave-sample"))
            response.status = 500
            self.assert_rejection(502, lambda: relay.transcribe(8081, b"wave-sample"))

    def test_checks_origin_and_auth_before_processing_and_accepts_good_request(self):
        with (
            serve() as server,
            patch.object(relay, "normalize", return_value=b"WAV") as decode,
            patch.object(relay, "transcribe", return_value="Question un : deux points.") as whisper,
        ):
            status, headers, _ = request(
                server, "OPTIONS", {
                    "Origin": ORIGIN, "Access-Control-Request-Method": "POST",
                    "Access-Control-Request-Private-Network": "true",
                },
            )
            self.assertEqual(status, 204)
            self.assertEqual(headers["Access-Control-Allow-Origin"], ORIGIN)
            self.assertEqual(headers["Access-Control-Allow-Private-Network"], "true")
            for overrides, expected in (({"Origin": "https://other.invalid"}, 403), ({"Authorization": "Bearer invalide"}, 401)):
                with self.subTest(expected=expected):
                    status, headers, _ = request(server, "POST", {**AUTH, **overrides}, multipart(FILE + b"audio"))
                    self.assertEqual(status, expected)
                    if expected == 403:
                        self.assertIsNone(headers.get("Access-Control-Allow-Origin"))
            status, _, _ = request(server, "POST", {**AUTH, "Content-Length": str(relay.MAX_UPLOAD + 1)}, b"")
            self.assertEqual(status, 413)
            status, _, _ = request(server, "POST", AUTH, multipart(FILE + b"audio"), "/inference")
            self.assertEqual(status, 404)
            decode.assert_not_called()
            whisper.assert_not_called()

            status, headers, data = request(server, "POST", AUTH, multipart(FILE + b"audio", LANGUAGE + b"fr"))
            self.assertEqual((status, headers["Cache-Control"]), (200, "no-store"))
            self.assertEqual(json.loads(data), {"text": "Question un : deux points."})
            decode.assert_called_once_with("matroska", b"audio")
            whisper.assert_called_once_with(server.config.whisper_port, b"WAV", None)
            status, _, _ = request(server, "POST", AUTH, multipart(FILE + b"audio", PROMPT + CONTEXT.encode()))
            self.assertEqual(status, 200)
            whisper.assert_called_with(server.config.whisper_port, b"WAV", CONTEXT)

    def test_rejects_parallel_inference_without_queuing_audio(self):
        with serve() as server, server.inference_slot, patch.object(relay, "normalize") as decode:
            status, _, _ = request(server, "POST", AUTH, multipart(FILE + b"audio"))
            self.assertEqual(status, 429)
            decode.assert_not_called()


if __name__ == "__main__":
    unittest.main()
