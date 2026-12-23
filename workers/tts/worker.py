"""Long-lived JSON-line TTS worker using VieNeu-TTS v3 Turbo (Section 10.1).

Protocol:
- Reads one UTF-8 JSON object per line from stdin.
- Writes one UTF-8 JSON object per line to stdout.
- All diagnostic logs and library output are redirected to stderr.
"""

from __future__ import annotations

import contextlib
import json
import math
import os
import sys
import time
import wave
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
    sys.stderr.write(f"[tts-worker] {message}\n")
    sys.stderr.flush()


def analyze_wav(wav_path: Path) -> dict[str, Any]:
    if not wav_path.exists() or wav_path.stat().st_size == 0:
        raise RuntimeError(f"Output WAV missing or empty: {wav_path}")

    with wave.open(str(wav_path), "rb") as wf:
        channels = wf.getnchannels()
        sample_width = wf.getsampwidth()
        sample_rate = wf.getframerate()
        n_frames = wf.getnframes()
        raw = wf.readframes(n_frames)

    duration_sec = n_frames / float(sample_rate) if sample_rate > 0 else 0.0
    if n_frames == 0 or sample_width not in (2, 4):
        return {
            "durationSec": round(duration_sec, 4),
            "sampleRate": sample_rate,
            "channels": channels,
            "sampleWidth": sample_width,
            "rms": None,
            "peak": None,
            "isSilent": n_frames == 0,
            "isClipped": False,
        }

    import array

    typecode = "h" if sample_width == 2 else "i"
    max_val = float((1 << (8 * sample_width - 1)) - 1)
    samples = array.array(typecode)
    samples.frombytes(raw)
    if sys.byteorder == "big":
        samples.byteswap()

    sum_sq = 0.0
    peak_abs = 0.0
    clipped_count = 0
    clip_threshold = max_val * 0.995
    for s in samples:
        v = abs(float(s))
        if v > peak_abs:
            peak_abs = v
        if v >= clip_threshold:
            clipped_count += 1
        norm = v / max_val
        sum_sq += norm * norm

    rms = math.sqrt(sum_sq / max(len(samples), 1))
    peak = peak_abs / max_val
    clip_ratio = clipped_count / max(len(samples), 1)
    return {
        "durationSec": round(duration_sec, 4),
        "sampleRate": sample_rate,
        "channels": channels,
        "sampleWidth": sample_width,
        "rms": round(rms, 6),
        "peak": round(peak, 6),
        "isSilent": rms < 0.001,
        "isClipped": clip_ratio > 0.01,
    }


def normalize_preset_voices(raw_voices: Any) -> list[dict[str, str]]:
    result: list[dict[str, str]] = []
    if not raw_voices:
        return result
    for item in raw_voices:
        if isinstance(item, (list, tuple)) and len(item) >= 2:
            desc, voice_id = str(item[0]), str(item[1])
            result.append({"id": voice_id, "description": desc})
        elif isinstance(item, dict):
            voice_id = str(item.get("id") or item.get("name") or "")
            desc = str(item.get("description") or voice_id)
            if voice_id:
                result.append({"id": voice_id, "description": desc})
        else:
            s = str(item)
            result.append({"id": s, "description": s})
    return result


def build_temp_wav_path(out_path: Path) -> Path:
    """Build a sibling temp file that keeps the .wav extension for soundfile format detection."""
    suffix = out_path.suffix if out_path.suffix else ".wav"
    return out_path.with_name(f"{out_path.stem}.tmp{suffix}")


class VieNeuEngine:
    def __init__(self, mode: str = "v3turbo") -> None:
        self.mode = mode
        self._tts: Any = None

    def _ensure_loaded(self) -> Any:
        if self._tts is None:
            log_err(f"Loading VieNeu(mode={self.mode!r})...")
            t0 = time.perf_counter()
            with contextlib.redirect_stdout(sys.stderr):
                from vieneu import Vieneu

                self._tts = Vieneu(mode=self.mode)
            log_err(f"VieNeu loaded in {time.perf_counter() - t0:.2f}s")
        return self._tts

    def list_voices(self) -> list[dict[str, str]]:
        tts = self._ensure_loaded()
        with contextlib.redirect_stdout(sys.stderr):
            raw = tts.list_preset_voices()
        return normalize_preset_voices(raw)

    def synthesize(
        self,
        text: str,
        output_path: str,
        voice: str | None = None,
        ref_audio: str | None = None,
        denoise: bool = True,
    ) -> dict[str, Any]:
        tts = self._ensure_loaded()
        out_path = Path(output_path)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        temp_path = build_temp_wav_path(out_path)

        t0 = time.perf_counter()
        with contextlib.redirect_stdout(sys.stderr):
            if ref_audio:
                ref_path = Path(ref_audio)
                if not ref_path.exists():
                    raise FileNotFoundError(f"Reference voice file not found: {ref_path}")
                audio = tts.infer(text=text, ref_audio=str(ref_path), denoise=denoise)
                used_voice = f"ref:{ref_path.name}"
            else:
                voice_arg: Any = voice
                if voice and hasattr(tts, "get_preset_voice"):
                    try:
                        voice_arg = tts.get_preset_voice(voice)
                    except Exception:
                        voice_arg = voice
                if voice_arg is not None:
                    audio = tts.infer(text=text, voice=voice_arg)
                    used_voice = str(voice)
                else:
                    audio = tts.infer(text=text)
                    used_voice = "default"
            tts.save(audio, str(temp_path))

        os.replace(temp_path, out_path)
        elapsed_sec = time.perf_counter() - t0
        metrics = analyze_wav(out_path)
        return {
            "outputPath": str(out_path),
            "voice": used_voice,
            "elapsedSec": round(elapsed_sec, 4),
            "metrics": metrics,
        }

    def close(self) -> None:
        if self._tts is not None and hasattr(self._tts, "close"):
            with contextlib.redirect_stdout(sys.stderr):
                self._tts.close()
            self._tts = None


def handle_request(engine: VieNeuEngine, req: dict[str, Any]) -> dict[str, Any]:
    req_id = req.get("id")
    cmd = req.get("cmd")
    try:
        if cmd == "ping":
            return {"id": req_id, "ok": True, "result": {"status": "ready", "mode": engine.mode}}
        if cmd == "list_voices":
            return {"id": req_id, "ok": True, "result": {"voices": engine.list_voices()}}
        if cmd == "synthesize":
            text = str(req.get("text", "")).strip()
            output_path = str(req.get("outputPath", "")).strip()
            if not text or not output_path:
                raise ValueError("'text' and 'outputPath' are required")
            res = engine.synthesize(
                text=text,
                output_path=output_path,
                voice=req.get("voice"),
                ref_audio=req.get("refAudio"),
                denoise=bool(req.get("denoise", True)),
            )
            return {"id": req_id, "ok": True, "result": res}
        if cmd == "shutdown":
            engine.close()
            return {"id": req_id, "ok": True, "result": {"shutdown": True}}
        raise ValueError(f"Unknown command: {cmd!r}")
    except Exception as exc:
        return {"id": req_id, "ok": False, "error": {"type": type(exc).__name__, "message": str(exc)}}


def main() -> int:
    ensure_utf8_stdio()
    mode = os.environ.get("VIENEU_MODE", "v3turbo")
    engine = VieNeuEngine(mode=mode)
    log_err("Worker started, waiting for JSON-line requests on stdin")
    try:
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
    finally:
        engine.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
