import http.client
import json
import sys
import tempfile
import threading
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import server as voice_server  # noqa: E402


class TestVoiceSidecar(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.out_dir = root / "out"
        self.temp_dir = root / "tmp"
        self.token = "test-ephemeral-token-xyz"
        self.srv = voice_server.build_server(
            0, self.out_dir, self.temp_dir, self.token, None
        )
        self.port = self.srv.server_address[1]
        self.thread = threading.Thread(target=self.srv.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.srv.shutdown()
        self.srv.server_close()
        self.tmp.cleanup()

    def _req(self, method: str, path: str, headers: dict[str, str] | None = None, body: bytes | None = None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        conn.request(method, path, body=body, headers=headers or {})
        resp = conn.getresponse()
        data = resp.read()
        conn.close()
        return resp.status, data

    def test_requires_valid_session_token(self) -> None:
        status, _ = self._req("GET", "/health")
        self.assertEqual(status, 401)

        status, _ = self._req("GET", "/health", headers={"X-Nexus-Token": "wrong"})
        self.assertEqual(status, 401)

        status, raw = self._req("GET", "/health", headers={"X-Nexus-Token": self.token})
        self.assertEqual(status, 200)
        self.assertTrue(json.loads(raw)["ok"])

    def test_rejects_stub_endpoints_and_path_traversal(self) -> None:
        headers = {"X-Nexus-Token": self.token}
        for stub_path in ("/api/vram", "/api/video-dub", "/api/morphing"):
            status, _ = self._req("POST", stub_path, headers=headers, body=b"{}")
            self.assertEqual(status, 404)

        status, _ = self._req("GET", "/audios/../secret.txt", headers=headers)
        self.assertEqual(status, 400)

    def test_serves_generated_audio_safely_and_validates_clone_inputs(self) -> None:
        self.out_dir.mkdir(parents=True, exist_ok=True)
        sample_out = self.out_dir / "sample.wav"
        sample_out.write_bytes(b"RIFFdemo")

        headers = {"X-Nexus-Token": self.token}
        status, data = self._req("GET", "/audios/sample.wav", headers=headers)
        self.assertEqual(status, 200)
        self.assertEqual(data, b"RIFFdemo")

        bad_payload = json.dumps({"engine": "invalid", "text": "ola", "samplePath": str(sample_out)}).encode()
        status, _ = self._req(
            "POST",
            "/api/clone",
            headers={**headers, "Content-Type": "application/json", "Content-Length": str(len(bad_payload))},
            body=bad_payload,
        )
        self.assertEqual(status, 400)

        empty_transcribe = json.dumps({"language": "pt"}).encode()
        status, _ = self._req(
            "POST",
            "/api/transcribe",
            headers={**headers, "Content-Type": "application/json", "Content-Length": str(len(empty_transcribe))},
            body=empty_transcribe,
        )
        self.assertEqual(status, 400)


if __name__ == "__main__":
    unittest.main()
