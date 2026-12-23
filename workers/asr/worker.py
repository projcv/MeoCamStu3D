"""Long-lived JSON-line ASR worker using faster-whisper (Section 10.2).

Protocol:
- Reads one UTF-8 JSON object per line from stdin.
- Writes one UTF-8 JSON object per line to stdout.
- All diagnostic logs go to stderr.
"""

from __future__ import annotations

import contextlib
import json
import os
import sys
import time
from pathlib import Path
from typing import Any


def ensure_utf8_stdio() -> None:
    if hasattr(sys.stdin, "reconfigure"):
        sys.stdin.reconfigure(encoding="utf-8")
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8")


def log_err(message: str) -> None:
    sys.stderr.write(f"[asr-worker] {message}\n")
    sys.stderr.flush()


class FasterWhisperEngine:
    def __init__(
        self,
        model_size: str = "medium",
        device: str = "cpu",
        compute_type: str = "int8",
        download_root: str | None = None,
    ) -> None:
        self.model_size = model_size
        self.device = device
        self.compute_type = compute_type
        self.download_root = download_root
        self._model: Any = None
        self.load_elapsed_sec: float | None = None

    def _ensure_loaded(self) -> Any:
        if self._model is None:
            log_err(
                f"Loading faster-whisper model={self.model_size!r} "
                f"device={self.device!r} compute_type={self.compute_type!r}..."
            )
            t0 = time.perf_counter()
            with contextlib.redirect_stdout(sys.stderr):
                from faster_whisper import WhisperModel

                kwargs: dict[str, Any] = {
                    "device": self.device,
                    "compute_type": self.compute_type,
                }
                if self.download_root:
                    Path(self.download_root).mkdir(parents=True, exist_ok=True)
                    kwargs["download_root"] = self.download_root
                self._model = WhisperModel(self.model_size, **kwargs)
            self.load_elapsed_sec = round(time.perf_counter() - t0, 4)
            log_err(f"faster-whisper loaded in {self.load_elapsed_sec:.2f}s")
        return self._model

    def transcribe_words(self, audio_path: str, language: str = "vi") -> dict[str, Any]:
        wav_path = Path(audio_path)
        if not wav_path.exists():
            raise FileNotFoundError(f"Audio file not found: {wav_path}")

        model = self._ensure_loaded()
        t0 = time.perf_counter()
        words: list[dict[str, Any]] = []
        segments_out: list[dict[str, Any]] = []

        with contextlib.redirect_stdout(sys.stderr):
            segments, info = model.transcribe(
                str(wav_path),
                language=language,
                word_timestamps=True,
                vad_filter=False,
            )
            for seg in segments:
                seg_words: list[dict[str, Any]] = []
                for w in seg.words or []:
                    entry = {
                        "word": w.word.strip(),
                        "start": round(float(w.start), 4),
                        "end": round(float(w.end), 4),
                        "probability": round(float(w.probability), 4),
                    }
                    if entry["word"]:
                        words.append(entry)
                        seg_words.append(entry)
                segments_out.append(
                    {
                        "start": round(float(seg.start), 4),
                        "end": round(float(seg.end), 4),
                        "text": seg.text.strip(),
                        "words": seg_words,
                    }
                )

        elapsed_sec = round(time.perf_counter() - t0, 4)
        return {
            "audioPath": str(wav_path),
            "language": getattr(info, "language", language),
            "languageProbability": round(float(getattr(info, "language_probability", 0.0)), 4),
            "durationSec": round(float(getattr(info, "duration", 0.0)), 4),
            "loadElapsedSec": self.load_elapsed_sec,
            "transcribeElapsedSec": elapsed_sec,
            "wordCount": len(words),
            "words": words,
            "segments": segments_out,
        }


def handle_request(engine: FasterWhisperEngine, req: dict[str, Any]) -> dict[str, Any]:
    req_id = req.get("id")
    cmd = req.get("cmd")
    try:
        if cmd == "ping":
            return {
                "id": req_id,
                "ok": True,
                "result": {
                    "status": "ready",
                    "model": engine.model_size,
                    "device": engine.device,
                    "computeType": engine.compute_type,
                },
            }
        if cmd == "transcribe":
            audio_path = str(req.get("audioPath", "")).strip()
            language = str(req.get("language", "vi"))
            if not audio_path:
                raise ValueError("'audioPath' is required")
            return {"id": req_id, "ok": True, "result": engine.transcribe_words(audio_path, language=language)}
        if cmd == "shutdown":
            return {"id": req_id, "ok": True, "result": {"shutdown": True}}
        raise ValueError(f"Unknown command: {cmd!r}")
    except Exception as exc:
        return {"id": req_id, "ok": False, "error": {"type": type(exc).__name__, "message": str(exc)}}


def main() -> int:
    ensure_utf8_stdio()
    engine = FasterWhisperEngine(
        model_size=os.environ.get("WHISPER_MODEL", "medium"),
        device=os.environ.get("WHISPER_DEVICE", "cpu"),
        compute_type=os.environ.get("WHISPER_COMPUTE_TYPE", "int8"),
        download_root=os.environ.get("WHISPER_DOWNLOAD_ROOT") or None,
    )
    log_err("Worker started, waiting for JSON-line requests on stdin")
    for line in sys.stdin:
        stripped = line.strip()
        if not stripped:
            continue
        try:
            req = json.loads(stripped)
        except json.JSONDecodeError as exc:
            resp = {"id": None, "ok": False, "error": {"type": "JSONDecodeError", "message": str(exc)}}
            sys.stdout.write(json.dumps(resp, ensure_ascii=False) + "\n")
            sys.stdout.flush()
            continue

        resp = handle_request(engine, req)
        sys.stdout.write(json.dumps(resp, ensure_ascii=False) + "\n")
        sys.stdout.flush()
        if req.get("cmd") == "shutdown":
            break
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
