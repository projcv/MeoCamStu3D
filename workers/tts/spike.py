"""M0 Spike: Verify VieNeu-TTS v3 Turbo preset voices and WAV synthesis on CPU."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from worker import VieNeuEngine, ensure_utf8_stdio


DEFAULT_TEXT = "Xin chào, đây là bài kiểm tra giọng đọc của Méo Cam Studio."


def main() -> int:
    ensure_utf8_stdio()
    parser = argparse.ArgumentParser(description="M0 VieNeu-TTS v3 Turbo spike")
    parser.add_argument("--out", required=True, help="Output WAV path")
    parser.add_argument("--voices-out", required=True, help="Output JSON path for preset voices")
    parser.add_argument("--voice", default=None, help="Preset voice id/name (optional)")
    parser.add_argument("--ref-audio", default=None, help="Local reference WAV path for voice cloning (optional)")
    parser.add_argument("--text", default=DEFAULT_TEXT, help="Vietnamese sentence to synthesize")
    parser.add_argument("--mode", default="v3turbo", help="VieNeu mode (default: v3turbo)")
    args = parser.parse_args()

    engine = VieNeuEngine(mode=args.mode)
    try:
        voices = engine.list_voices()
        voices_path = Path(args.voices_out)
        voices_path.parent.mkdir(parents=True, exist_ok=True)
        voices_path.write_text(json.dumps(voices, ensure_ascii=False, indent=2), encoding="utf-8")

        selected_voice = args.voice
        if not args.ref_audio and not selected_voice and voices:
            selected_voice = voices[0]["id"]

        result = engine.synthesize(
            text=args.text,
            output_path=args.out,
            voice=selected_voice,
            ref_audio=args.ref_audio,
        )
        metrics = result["metrics"]
        duration_sec = float(metrics.get("durationSec") or 0.0)
        elapsed_sec = float(result["elapsedSec"])
        rtf = round(elapsed_sec / duration_sec, 4) if duration_sec > 0 else None

        summary = {
            "ok": not metrics["isSilent"] and not metrics["isClipped"] and duration_sec > 0.3,
            "mode": args.mode,
            "presetVoiceCount": len(voices),
            "presetVoicesSample": voices[:10],
            "selectedVoice": result["voice"],
            "outputWav": result["outputPath"],
            "voicesJson": str(voices_path),
            "elapsedSec": elapsed_sec,
            "durationSec": duration_sec,
            "realTimeFactor": rtf,
            "metrics": metrics,
        }
        sys.stdout.write(json.dumps(summary, ensure_ascii=False, indent=2) + "\n")
        return 0 if summary["ok"] else 2
    finally:
        engine.close()


if __name__ == "__main__":
    raise SystemExit(main())
