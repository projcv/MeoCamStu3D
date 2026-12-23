"""M0 Spike: Verify faster-whisper 'medium' word timestamps on a Vietnamese WAV."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from worker import FasterWhisperEngine, ensure_utf8_stdio


def main() -> int:
    ensure_utf8_stdio()
    parser = argparse.ArgumentParser(description="M0 faster-whisper word timestamp spike")
    parser.add_argument("--audio", required=True, help="Input WAV path")
    parser.add_argument("--out", required=True, help="Output JSON path for word timestamps")
    parser.add_argument("--model", default="medium", help="Whisper model size (default: medium)")
    parser.add_argument("--compute-type", default="int8", help="Compute type on CPU (default: int8)")
    parser.add_argument("--download-root", default=None, help="Directory to store downloaded models")
    parser.add_argument("--language", default="vi", help="Language code (default: vi)")
    args = parser.parse_args()

    engine = FasterWhisperEngine(
        model_size=args.model,
        device="cpu",
        compute_type=args.compute_type,
        download_root=args.download_root,
    )
    result = engine.transcribe_words(args.audio, language=args.language)
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")

    valid_timestamps = all(w["end"] >= w["start"] >= 0 for w in result["words"])
    summary = {
        "ok": result["wordCount"] > 0 and valid_timestamps,
        "model": args.model,
        "computeType": args.compute_type,
        "audioPath": result["audioPath"],
        "outputJson": str(out_path),
        "durationSec": result["durationSec"],
        "loadElapsedSec": result["loadElapsedSec"],
        "transcribeElapsedSec": result["transcribeElapsedSec"],
        "wordCount": result["wordCount"],
        "wordsPreview": result["words"][:12],
    }
    sys.stdout.write(json.dumps(summary, ensure_ascii=False, indent=2) + "\n")
    return 0 if summary["ok"] else 2


if __name__ == "__main__":
    raise SystemExit(main())
