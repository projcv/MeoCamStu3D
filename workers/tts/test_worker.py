"""Regression tests for workers/tts/worker.py (no external dependencies required)."""

from __future__ import annotations

import unittest
from pathlib import Path

from worker import build_temp_wav_path, normalize_preset_voices


class TestTtsWorkerHelpers(unittest.TestCase):
    def test_build_temp_wav_path_keeps_wav_extension_for_soundfile(self) -> None:
        out = Path("D:/99. New tool/.tmp/m0-spike/tts-spike.wav")
        temp = build_temp_wav_path(out)
        self.assertEqual(temp.parent, out.parent)
        self.assertEqual(temp.name, "tts-spike.tmp.wav")
        self.assertEqual(temp.suffix.lower(), ".wav")
        self.assertNotEqual(temp, out)

    def test_build_temp_wav_path_defaults_to_wav_when_no_suffix(self) -> None:
        out = Path("output/line01")
        temp = build_temp_wav_path(out)
        self.assertEqual(temp.name, "line01.tmp.wav")

    def test_normalize_preset_voices_handles_tuples_and_dicts(self) -> None:
        raw = [
            ("Minh Đức — Nam · Bắc", "Minh Đức"),
            {"id": "Trúc Ly", "description": "Nữ · Bắc"},
        ]
        normalized = normalize_preset_voices(raw)
        self.assertEqual(
            normalized,
            [
                {"id": "Minh Đức", "description": "Minh Đức — Nam · Bắc"},
                {"id": "Trúc Ly", "description": "Nữ · Bắc"},
            ],
        )


if __name__ == "__main__":
    unittest.main()
