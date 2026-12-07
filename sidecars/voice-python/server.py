#!/usr/bin/env python3
"""
AStrians Nexus — Sidecar Python de Clonagem de Voz IA.
Reutiliza os motores reais de `clonador_voz/` com isolamento em loopback (127.0.0.1),
autenticação por token efémero de sessão (X-Nexus-Token) e sem endpoints stub/simulados.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import hmac
import importlib
import json
import mimetypes
import os
import shutil
import sys
from datetime import datetime
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from socketserver import ThreadingMixIn
from typing import Any


class ThreadingHTTPServer(ThreadingMixIn, HTTPServer):
    daemon_threads = True


def create_handler(
    output_dir: Path,
    temp_dir: Path,
    session_token: str,
    engines_dir: Path | None,
) -> type[BaseHTTPRequestHandler]:
    output_dir.mkdir(parents=True, exist_ok=True)
    temp_dir.mkdir(parents=True, exist_ok=True)

    if engines_dir and engines_dir.exists() and str(engines_dir) not in sys.path:
        sys.path.insert(0, str(engines_dir))

    class VoiceSidecarHandler(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args: Any) -> None:  # noqa: D401
            sys.stdout.write(f"[voice-sidecar] {fmt % args}\n")
            sys.stdout.flush()

        def _check_auth(self) -> bool:
            if not session_token:
                return True
            provided = self.headers.get("X-Nexus-Token", "")
            if hmac.compare_digest(provided, session_token):
                return True
            self._send_json({"ok": False, "error": "Token de sessão inválido."}, status=401)
            return False

        def _send_json(self, payload: dict[str, Any], status: int = 200) -> None:
            raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self) -> None:  # noqa: N802
            if not self._check_auth():
                return
            url_path = self.path.split("?")[0]

            if url_path == "/health":
                self._send_json({"ok": True, "service": "nexus-voice-sidecar"})
                return

            if url_path == "/api/engines":
                gradio_ok = importlib.util.find_spec("gradio_client") is not None
                eleven_ok = importlib.util.find_spec("elevenlabs") is not None
                engines_present = bool(engines_dir and (engines_dir / "f5_tts_nuvem_gratis.py").exists())
                self._send_json(
                    {
                        "ok": True,
                        "enginesDirAvailable": engines_present,
                        "dependencies": {
                            "gradio_client": gradio_ok,
                            "elevenlabs": eleven_ok,
                        },
                        "secrets": {
                            "elevenlabsConfigured": bool(os.getenv("ELEVENLABS_API_KEY", "").strip()),
                            "hfConfigured": bool(os.getenv("HF_TOKEN", "").strip()),
                        },
                    }
                )
                return

            if url_path.startswith("/audios/"):
                rel_name = url_path[len("/audios/") :].lstrip("/")
                if not rel_name or "/" in rel_name or "\\" in rel_name:
                    self._send_json({"ok": False, "error": "Nome de ficheiro inválido."}, status=400)
                    return
                candidate = (output_dir / rel_name).resolve()
                if candidate.parent != output_dir.resolve() or not candidate.is_file():
                    self._send_json({"ok": False, "error": "Áudio não encontrado."}, status=404)
                    return
                mime_type, _ = mimetypes.guess_type(str(candidate))
                self.send_response(200)
                self.send_header("Content-Type", mime_type or "application/octet-stream")
                self.send_header("Content-Length", str(candidate.stat().st_size))
                self.end_headers()
                with candidate.open("rb") as fh:
                    shutil.copyfileobj(fh, self.wfile)
                return

            self._send_json({"ok": False, "error": "Endpoint não encontrado."}, status=404)

        def do_POST(self) -> None:  # noqa: N802
            if not self._check_auth():
                return
            url_path = self.path.split("?")[0]
            if url_path == "/api/transcribe":
                self._handle_transcribe()
                return
            if url_path != "/api/clone":
                self._send_json({"ok": False, "error": "Endpoint não encontrado."}, status=404)
                return

            try:
                content_length = int(self.headers.get("Content-Length", "0"))
                if content_length <= 0 or content_length > 30 * 1024 * 1024:
                    self._send_json({"ok": False, "error": "Tamanho de pedido inválido."}, status=400)
                    return

                raw_body = self.rfile.read(content_length)
                data = json.loads(raw_body.decode("utf-8"))
                text = str(data.get("text", "")).strip()
                engine = str(data.get("engine", "f5")).strip().lower()
                ref_text = str(data.get("refText", "")).strip()
                voice_name = str(data.get("voiceName", "Minha Voz")).strip() or "Minha Voz"
                sample_path_str = str(data.get("samplePath", "")).strip()
                sample_b64 = data.get("sampleBase64")
                sample_ext = str(data.get("sampleExt", ".wav")).strip() or ".wav"

                if not text:
                    self._send_json({"ok": False, "error": "Texto obrigatório."}, status=400)
                    return

                if engine not in {"f5", "xtts", "elevenlabs"}:
                    self._send_json({"ok": False, "error": f"Motor desconhecido: {engine}"}, status=400)
                    return

                timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
                if sample_b64:
                    sample_bytes = base64.b64decode(sample_b64)
                    safe_ext = sample_ext if sample_ext.startswith(".") else f".{sample_ext}"
                    sample_file = temp_dir / f"amostra_{timestamp}{safe_ext}"
                    sample_file.write_bytes(sample_bytes)
                elif sample_path_str:
                    sample_file = Path(sample_path_str).resolve()
                    if not sample_file.is_file():
                        self._send_json({"ok": False, "error": "Ficheiro de amostra não encontrado."}, status=400)
                        return
                    sample_bytes = sample_file.read_bytes()
                else:
                    self._send_json({"ok": False, "error": "Amostra de áudio obrigatória."}, status=400)
                    return

                digest = hashlib.sha256(
                    f"{engine}:{voice_name}:{text}".encode("utf-8") + sample_bytes[:256]
                ).hexdigest()[:16]
                out_ext = ".wav" if engine == "f5" else ".mp3"
                out_filename = f"nexus_voice_{engine}_{timestamp}_{digest}{out_ext}"
                out_path = output_dir / out_filename

                if engine == "f5":
                    mod = importlib.import_module("f5_tts_nuvem_gratis")
                    mod.clone_with_f5_cloud_free(
                        str(sample_file),
                        text,
                        reference_text=ref_text,
                        output_filename=str(out_path),
                        hf_token=os.getenv("HF_TOKEN") or None,
                    )
                elif engine == "xtts":
                    mod = importlib.import_module("coqui_xtts_clone")
                    mod.clone_with_xtts_free(
                        str(sample_file),
                        text,
                        output_filename=str(out_path),
                        hf_token=os.getenv("HF_TOKEN") or None,
                    )
                else:
                    mod = importlib.import_module("elevenlabs_clone")
                    mod.clone_with_elevenlabs(
                        str(sample_file),
                        text,
                        voice_name=voice_name,
                        output_filename=str(out_path),
                        api_key=os.getenv("ELEVENLABS_API_KEY") or None,
                    )

                size_bytes = out_path.stat().st_size if out_path.exists() else 0
                self._send_json(
                    {
                        "ok": True,
                        "engine": engine,
                        "voiceName": voice_name,
                        "fileName": out_filename,
                        "filePath": str(out_path),
                        "sizeBytes": size_bytes,
                    }
                )
            except Exception as exc:  # noqa: BLE001
                self._send_json({"ok": False, "error": str(exc)}, status=500)

        def _handle_transcribe(self) -> None:
            try:
                content_length = int(self.headers.get("Content-Length", "0"))
                if content_length <= 0 or content_length > 30 * 1024 * 1024:
                    self._send_json({"ok": False, "error": "Tamanho de áudio inválido."}, status=400)
                    return
                data = json.loads(self.rfile.read(content_length).decode("utf-8"))
                audio_b64 = data.get("audioBase64")
                file_path_str = str(data.get("filePath", "")).strip()
                language = str(data.get("language", "pt")).strip() or "pt"
                mime = str(data.get("mimeType", "audio/webm")).lower()
                ext = ".wav" if "wav" in mime else ".mp3" if "mpeg" in mime or "mp3" in mime else ".webm"

                tmp_file: Path | None = None
                if audio_b64:
                    raw_bytes = base64.b64decode(audio_b64)
                    if not raw_bytes:
                        self._send_json({"ok": False, "error": "Payload de áudio vazio."}, status=400)
                        return
                    tmp_file = temp_dir / f"transcribe_{datetime.now().strftime('%Y%m%d_%H%M%S_%f')}{ext}"
                    tmp_file.write_bytes(raw_bytes)
                    audio_path = tmp_file
                elif file_path_str:
                    audio_path = Path(file_path_str).resolve()
                    if not audio_path.is_file():
                        self._send_json({"ok": False, "error": "Ficheiro de áudio não encontrado."}, status=400)
                        return
                else:
                    self._send_json({"ok": False, "error": "Áudio obrigatório para transcrição."}, status=400)
                    return

                try:
                    if importlib.util.find_spec("faster_whisper") is not None:
                        fw = importlib.import_module("faster_whisper")
                        model = fw.WhisperModel("base", device="cpu", compute_type="int8")
                        segments, _info = model.transcribe(str(audio_path), language=language[:2])
                        text = " ".join(seg.text.strip() for seg in segments).strip()
                        self._send_json({"ok": True, "text": text, "engine": "faster-whisper"})
                        return

                    if importlib.util.find_spec("whisper") is not None:
                        wh = importlib.import_module("whisper")
                        model = wh.load_model("base")
                        result = model.transcribe(str(audio_path), language=language[:2])
                        self._send_json({"ok": True, "text": str(result.get("text", "")).strip(), "engine": "openai-whisper"})
                        return

                    if importlib.util.find_spec("speech_recognition") is not None and audio_path.suffix.lower() == ".wav":
                        sr = importlib.import_module("speech_recognition")
                        recognizer = sr.Recognizer()
                        with sr.AudioFile(str(audio_path)) as src:
                            audio_data = recognizer.record(src)
                        text = recognizer.recognize_google(audio_data, language="pt-PT")
                        self._send_json({"ok": True, "text": text, "engine": "speech_recognition"})
                        return

                    self._send_json(
                        {
                            "ok": False,
                            "error": "Motor de transcrição local não instalado no Python (faster-whisper / whisper). Use o ditado nativo ou transcrição assistida.",
                        },
                        status=200,
                    )
                finally:
                    if tmp_file and tmp_file.exists():
                        tmp_file.unlink(missing_ok=True)
            except Exception as exc:  # noqa: BLE001
                self._send_json({"ok": False, "error": str(exc)}, status=500)

    return VoiceSidecarHandler


def build_server(
    port: int,
    output_dir: Path,
    temp_dir: Path,
    session_token: str,
    engines_dir: Path | None,
) -> ThreadingHTTPServer:
    handler = create_handler(output_dir, temp_dir, session_token, engines_dir)
    return ThreadingHTTPServer(("127.0.0.1", port), handler)


def main() -> None:
    parser = argparse.ArgumentParser(description="AStrians Nexus Voice Sidecar")
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--output-dir", required=True)
    parser.add_argument("--temp-dir", required=True)
    parser.add_argument("--engines-dir", default="")
    args = parser.parse_args()

    token = os.getenv("NEXUS_VOICE_TOKEN", "")
    engines_dir = Path(args.engines_dir) if args.engines_dir else None
    server = build_server(
        args.port,
        Path(args.output_dir),
        Path(args.temp_dir),
        token,
        engines_dir,
    )
    actual_port = server.server_address[1]
    print(f"NEXUS_VOICE_READY port={actual_port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
