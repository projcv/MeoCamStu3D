# Progress Log — Méo Cam Studio

## Milestone Status

| Milestone | Scope | Sandbox Status | Windows Owner Verification | Overall Status |
|---|---|---|---|---|
| M0 | Repo skeleton; `studio:doctor`; spikes (VieNeu, faster-whisper, WebGL, FFmpeg) | PASS | PASS (Run #3 confirmed all spikes + owner approved; `av` bumped to `18.1.1`) | **Done** |
| M1 | Schemas, parser, `studio:validate`, guide export | PASS (29/29 tests) | PASS (6/6 PASS, 0 FAIL, 0 NOT RUN; owner approved `guide-cartoon-3d.md`) | **Done** |
| M2 | TTS, alignment, timeline, mix | PASS (39/39 tests + fake CLI) | Pending (`scripts/windows/m2-check.ps1`) | Awaiting owner Windows run & approval |
| M3a | Character rig and character sheet | Not started | — | Pending |
| M3b | Playwright engine; `cartoon-3d` (30s MP4) | Not started | — | Pending |
| M4 | End-to-end CLI with resume/cancel; external agent guide test | Not started | — | Pending |
| M5 | Web UI (Section 11) | Not started | — | Pending |
| M6 | `stickman` skill | Not started | — | Pending |
| M7 | Optional Gemini mode | Not started | — | Pending |
| M8 | Remotion adapter + `motion-graphic` | Not started | — | Pending |

---

## M0 — Repo Skeleton, Doctor & Spikes (Done — 2026-12-23)

### Verified Windows Baseline (`D:\99. New tool`, Run #3: 2026-12-23 10:48 +07:00)
- **Hardware & Toolchain:** Windows `10.0.26300` (PS `5.1.26100.10248`), `13th Gen Intel(R) Core(TM) i5-13420H` (12 logical cores), `31.53 GB RAM`, `Intel(R) UHD Graphics`, `Node v25.0.0`, `pnpm 12.30.1`, `uv 0.13.14`, `CPython 3.12.16`, `FFmpeg 9.1` / `ffprobe 9.1`, `Playwright Chromium 161.0.8219.4`.
- **`studio:doctor`:** **PASS (12/12 PASS, 0 WARN, 0 FAIL)**.
- **VieNeu-TTS v3 Turbo (`vieneu==3.7.1`, `tokenizers==0.22.2`):** **PASS** — loaded in `7.39–9.32s`, `23` preset voices listed, synthesized `4.16s` 48 kHz WAV in `2.6891s` (**RTF `0.6464`**, Run #2 `0.5774`), `rms=0.101339`, `peak=0.502243`, non-silent & non-clipped.
- **faster-whisper (`faster-whisper==1.2.1`, `av==18.1.1`, model `medium`, CPU `int8`):** **PASS** — cached load `7.61s`, transcribed `4.16s` WAV in `6.9489s`, produced `13` accurate Vietnamese word timestamps.
- **Playwright WebGL capture (1080×1920, 60 frames):** **PASS** — hardware GPU active (`ANGLE (Intel, Intel(R) UHD Graphics (0x0000A7A8) Direct3D11 vs_5_0 ps_5_0, D3D11)`), `pureRenderFps: 563–699`, **`captureFps: 15.87–17.42`**, deterministic frame 15 SHA-256 matched.
- **FFmpeg + ffprobe (captured WebGL frames + real TTS WAV, Vietnamese path with spaces):** **PASS** — `1080x1920`, `30 fps`, `h264`/`yuv420p`, `124 frames`, `aac`/`48000 Hz`, `avDriftSec=0.0267s` (<= 1 frame), encoded in `1.824s`.
- **M0 closing polish:** upgraded yanked `av==18.1.0` -> `av==18.1.1` in `workers/asr/pyproject.toml`; updated `windows-scripts.test.ts` to assert ASCII-safe source across all `scripts/windows/*.ps1` regardless of BOM stripping.

---

## M1 — Schemas, Parser, `studio:validate`, Guide Export (Done — 2026-12-23)

### Deliverables Created
- **`packages/schema`**: `slug.ts`, `schemas.ts` (Zod 4 `4.6.7`), `json-schema.ts` (JSON Schema Draft 2020-12).
- **`packages/parser`**: `loaders.ts`, `dialogue.ts`, `parser.ts` (safe YAML `yaml@2.9.1`, exact line numbers, suggestions), `guide.ts`.
- **Examples & CLIs**: `skills/cartoon-3d/examples/meo-di-hoc-muon.md`, `broken-sample.md`, `pnpm studio:validate`, `pnpm studio:guide`.
- **Windows Owner Verification Results (M1):** **PASS (6/6 PASS, 0 FAIL, 0 NOT RUN)** — `pnpm install`, `workers/asr av==18.1.1`, `typecheck & 29/29 tests`, valid example, broken sample exact lines, and Vietnamese `guide-cartoon-3d.md` export confirmed & approved by owner.

---

## M2 — TTS, Alignment, Timeline & Audio Mix (2026-12-23)

### Deliverables Created
- **`packages/schema`**: added `WavQualityMetricsSchema`, `AlignedWordSchema`, `LineAlignmentSchema`, `TimelineEventSchema`, `TimelineShotSchema`, `WordsJsonSchema` (+ `"words.schema.json"` export).
- **`packages/timeline`**:
  - `token-map.ts`: maps display tokens to spoken tokens (`[display|spoken]` overrides like `2026` -> 7 spoken words; strips `{tts: ...}` cues for alignment).
  - `align.ts`: Needleman-Wunsch sequence alignment between `faster-whisper` ASR tokens and expected spoken tokens, linear interpolation of unmatched tokens, monotonic bounds enforcement, reverse mapping back to display tokens (captions always use script text), and low-confidence flagging.
  - `timeline.ts`: `secondsToFrame()` and `buildTimeline()` outputting synchronized `words.json` + ordered `audioSegments` (lines, 0.3s pauses, and silent shots).
- **`packages/pipeline`**:
  - `atomic-fs.ts`: temp-file + retry-rename atomic writes (Windows lock safe).
  - `wav-utils.ts`: PCM WAV analyzer and Section 10.1 quality checks (exists, non-silent, non-clipped, plausible duration for word count).
  - `providers.ts` & `worker-client.ts`: `TtsProvider` / `AlignProvider` interfaces, deterministic `FakeTtsProvider` & `FakeAlignProvider`, plus long-lived `JsonLineWorkerProcess` (request ID, timeout, `PYTHONUTF8=1`, restart dead worker once then fail), `VieNeuTtsProvider` (preset + local `refAudio` voice cloning + placeholder fallback), and `FasterWhisperAlignProvider`.
  - `tts-cache.ts`: SHA-256 cache keys (`spokenText`, `voice`, `refAudio`, `modelVersion`, `settings`, `take`), multi-take manifest (`audio/tts-cache.json`) keeping old takes on disk.
  - `audio-mix.ts`: FFmpeg argument-array wrapper for conservative silence trimming (40ms lead / 60ms release), concatenation into 48 kHz `vo.wav`, and mixing + `-14 LUFS` / `TP < -1 dB` loudness normalization into 48 kHz `mix.wav` (with optional SFX + sidechain-ducked music) + `ffprobe` verification.
  - `audio-pipeline.ts`: `runAudioPipeline()` orchestrating parse, per-line cached TTS (up to 2 retries on quality failure), cached ASR alignment, `words.json`, `vo.wav`, `mix.wav`, and `job.json` state updates.
- **CLI & Windows Verification Pack**:
  - `pnpm studio:audio <video.md> [--project-dir] [--voice] [--ref-audio] [--regenerate] [--fake] [--json]` (`scripts/audio.ts`).
  - `scripts/windows/m2-check.ps1` (ASCII-safe PowerShell 5.1, supports `-Voice` / `-RefAudio`) and `docs/test-m2.vi.md`.

### Sandbox Verification Results (Linux, Node v22.24.0, FFmpeg 4.4.2)

| Check | Result | Measured Output / Notes |
|---|---|---|
| `pnpm install` (workspace links for `timeline` & `pipeline`) | PASS | `pnpm-lock.yaml` updated, supply-chain policies passed |
| `pnpm typecheck` (`tsc --noEmit`) | PASS | 0 errors |
| `pnpm test` (`vitest@4.1.12`) | PASS | 8 test files, **39/39 tests passed** (includes real FFmpeg e2e 1-line edit cache, take regeneration, quality retry, worker restart-once, SFX/music ducking mix, ASCII-safe `.ps1` regression) |
| `pnpm studio:audio ... --fake --json` | PASS | `vo.wav` `22.9787s` (`48000 Hz` mono), `mix.wav` `22.9787s` (`48000 Hz` stereo), `words.json` `22.9786s` (`689 frames`, `55 words`, `7 shots`) |
| Real VieNeu-TTS + faster-whisper M2 run & 1-line edit cache on Windows | NOT RUN | Sandbox lacks `uv`/Python 3.12 models; verified by `scripts/windows/m2-check.ps1` on Windows |

### Windows Owner Verification Results (M2)
- **Status:** Pending owner run of `scripts/windows/m2-check.ps1`.

