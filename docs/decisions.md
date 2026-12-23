# Architecture & Stack Decisions

All changes or clarifications to the pinned stack in `PLAN.md` Section 3 are recorded here for owner approval.

## D-001 (M0) — Pin `vitest@4.1.12` instead of `vitest@5.1.2`

- **Date:** 2026-12-23
- **Context:** `PLAN.md` Section 3 specifies Node.js 25 on the owner's Windows PC (v25.0.0) while the current agent sandbox runs Node.js 22.24.0.
- **Finding:** Checking npm metadata (Rule 0.4) showed `vitest@5.1.2` declares `"engines": { "node": "^22.12.0 || ^24.0.0 || >=26.0.0" }`, explicitly excluding Node 25. By contrast, `vitest@4.1.12` declares `"node": "^20.0.0 || ^22.0.0 || >=24.0.0"`, supporting both Node 22 and Node 25 cleanly.
- **Decision:** Pin `vitest` to `4.1.12` (exact) across the workspace so unit tests run cleanly on the owner's Node 25.0.0 machine without engine warnings or failures.
- **Status:** Applied in M0; stack unchanged (Vitest is the unit test runner alongside Vite).

## D-002 (M0) — Python 3.12 verification deferred to owner Windows run

- **Date:** 2026-12-23
- **Context:** `PLAN.md` Section 3 specifies Python 3.12 via `uv`, falling back to 3.11 only if verification at M0 fails.
- **Finding:** The agent sandbox lacks `uv` and Python 3.12 wheels for `vieneu==3.7.1` / `faster-whisper==1.2.1`. PyPI metadata confirms `vieneu==3.7.1` requires `Python >=3.10` and `faster-whisper==1.2.1` requires `Python >=3.9`.
- **Decision:** Keep `.python-version = 3.12` and `requires-python = ">=3.12,<3.13"` in both `workers/tts` and `workers/asr`, and verify during the owner's `scripts/windows/m0-check.ps1` run. If either worker fails on 3.12 on Windows, we will propose a 3.11 fallback here before changing it.
- **Status:** Verified on Windows (2026-12-23) — `uv sync --python 3.12` installed CPython `3.12.16` cleanly for both `workers/tts` and `workers/asr`.

## D-003 (M0) — Pin `tokenizers==0.22.2` alongside `vieneu==3.7.1` in `workers/tts`

- **Date:** 2026-12-23
- **Context:** During M0 Windows run #1, `workers/tts` resolved `tokenizers==1.0.0`, which removed `.encode(...)` on `tokenizers.Tokenizer` and caused `AttributeError: 'tokenizers.Tokenizer' object has no attribute 'encode'` inside `vieneu/_v3_turbo_engine/onnx_runtime_lite.py:291`.
- **Finding:** Owner confirmed their existing local VieNeu-TTS installation works cleanly with `tokenizers==0.22.2`.
- **Decision:** Pin `"tokenizers==0.22.2"` in `workers/tts/pyproject.toml` while keeping `"vieneu==3.7.1"` unchanged per `PLAN.md` Section 3.
- **Status:** Verified on Windows Run #2 (2026-12-23) — VieNeu-TTS v3 Turbo synthesized `4.08s` WAV in `2.36s` (RTF `0.5774`).

## D-004 (M0) — Pin `av==18.1.1` alongside `faster-whisper==1.2.1` in `workers/asr`

- **Date:** 2026-12-23
- **Context:** During M0 Windows run #2, `workers/asr` resolved `av==19.1.0`. PyAV 19 removed the `metadata_errors` keyword argument from `av.open()`, causing `TypeError: open() got an unexpected keyword argument 'metadata_errors'` inside `faster_whisper/audio.py:46`. Run #3 verified `av==18.1.0` works cleanly, while `uv` warned that `18.1.0` was yanked on PyPI in favor of `18.1.1` (double-free fix).
- **Decision:** Pin `"av==18.1.1"` in `workers/asr/pyproject.toml` while keeping `"faster-whisper==1.2.1"` unchanged per `PLAN.md` Section 3.
- **Status:** Verified on Windows Run #3 (faster-whisper transcribed 4.16s WAV to 13 Vietnamese words in 6.95s); bumped patch to `18.1.1`.



