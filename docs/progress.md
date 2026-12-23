# Progress Log — Méo Cam Studio

## Milestone Status

| Milestone | Scope | Sandbox Status | Windows Owner Verification | Overall Status |
|---|---|---|---|---|
| M0 | Repo skeleton; `studio:doctor`; spikes (VieNeu, faster-whisper, WebGL, FFmpeg) | PASS | PASS (Run #3 confirmed all spikes + owner approved; `av` bumped to `18.1.1`) | **Done** |
| M1 | Schemas, parser, `studio:validate`, guide export | PASS (29/29 tests) | PASS (6/6 PASS, 0 FAIL, 0 NOT RUN; owner approved `guide-cartoon-3d.md`) | **Done** |
| M2 | TTS, alignment, timeline, mix | PASS (39/39 tests + fake CLI) | PASS (4/4 PASS, 0 FAIL, 0 NOT RUN; owner approved) | **Done** |
| M3a | Character rig and character sheet | PASS (44/44 tests; Playwright PNG NOT RUN in sandbox) | Pending (`scripts/windows/m3a-check.ps1`) | Awaiting owner Windows run & visual approval |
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

- **Windows Owner Verification Results (M1):** **PASS (6/6 PASS, 0 FAIL, 0 NOT RUN)** — `pnpm install`, `workers/asr av==18.1.1`, `typecheck & 29/29 tests`, valid example, broken sample exact lines, and Vietnamese `guide-cartoon-3d.md` export confirmed & approved by owner.

---

## M2 — TTS, Alignment, Timeline & Audio Mix (Done — 2026-12-23)

- **Windows Owner Verification Results (M2, `2026-12-23 11:18 +07:00`):** **PASS (4/4 PASS, 0 FAIL, 0 NOT RUN)** — owner approved:
  - `pnpm install`, `pnpm typecheck`, `pnpm test` (`39/39` passed on Windows).
  - **Run 1 (real VieNeu + faster-whisper + FFmpeg):** synthesized 5 lines (`l1..l5`), `vo.wav = 22.0452s` (`48000 Hz` mono), `mix.wav = 22.0452s` (`48000 Hz` stereo), `words.json = 22.0453s` (`0.0001s` drift, `661 frames`, `55 words`, `7 shots`). `l1/l3/l4/l5` hit `matchRatio=1.0`; `l2` flagged `lowConfidence` (`0.4667`) because Whisper transcribed spoken year as digits `"2026"` while our aligner interpolated cleanly and kept display text `"2026"`.
  - **Run 2 (1-line edit cache):** re-synthesized & re-aligned **ONLY `l2`** (`take 2`, `3.6028s`); cache-hit all 4 unchanged lines (`l1, l3, l4, l5`); updated `vo.wav` / `mix.wav` to `21.6658s` (`650 frames`).

---

## M3a — Character Rig & Character Sheet (2026-12-23)

### Deliverables Created
- **Character Profiles & Catalog:**
  - `channels/meo-cam/characters/meo-cam.json` (`meo` — Méo Cam) and `channels/meo-cam/characters/ban-nho.json` (`ban` — Bạn Nhỏ, supporting friend for 2-character scenes).
  - Updated `skills/cartoon-3d/catalog.json` to register `ban` alongside `meo`.
- **`packages/shared-scene`:**
  - `browser/character-rig.mjs`: composite 3D Three.js character rig for `meo` (orange tabby cat in teal hoodie) and `ban` (cream-caramel bunny friend in blue sweater + sunny scarf). Face parts (curved eyes with iris/pupil/catchlights + upper/lower eyelids, eyebrows, cheek blush, muzzle puffs, nose, whiskers, resting + open speaking mouth + tongue) are child meshes attached directly to `headGroup` (Section 7). Feet sit flush at `y = 0.000` with world-space hand/foot/face anchors and `inspectGeometry(camera)`.
  - `browser/character-presets.mjs`, `browser/easing.mjs` (deterministic blink & speech mouth curves), `browser/studio-lighting.mjs` (3-point studio lighting + `RoomEnvironment` PMREM + contact shadow).
  - `local-assets.ts` (strict offline `http://meocam.local/` whitelist for Playwright) and `character-sheet-html.ts` (`2048×1720` PNG compositor rendering 3 allowed angles × 5 emotions + 4 verification panels: full-body grounding, blink closure, talking mouth front, talking mouth 3/4).
- **CLI & Windows Verification Pack:**
  - `pnpm studio:charsheet [--character meo|ban|all] [--out-dir <dir>] [--json]` (`scripts/character-sheet.ts`).
  - `scripts/windows/m3a-check.ps1` (ASCII-safe PowerShell 5.1) and `docs/test-m3a.vi.md`.

### Sandbox Verification Results (Linux, Node v22.24.0)

| Check | Result | Measured Output / Notes |
|---|---|---|
| `pnpm install` (workspace links for `@meocam/shared-scene`) | PASS | `pnpm-lock.yaml` updated, supply-chain policies passed |
| `pnpm typecheck` (`tsc --noEmit`) | PASS | 0 errors |
| `pnpm test` (`vitest@4.1.12`) | PASS | 9 test files, **44/44 tests passed** (verified all 30 character × angle × emotion combinations pass head-attachment, camera-facing visibility, safe-area framing, `|groundOffsetY| <= 0.015`, blink/mouth animation, 6 actions, and local asset security) |
| `pnpm studio:charsheet` (Playwright WebGL PNG generation) | NOT RUN | Sandbox lacks Playwright Chromium binary; verified by `scripts/windows/m3a-check.ps1` on Windows |

### Windows Owner Verification Results (M3a)
- **Status:** Pending owner run of `scripts/windows/m3a-check.ps1` and visual approval of `character-sheet-meo.png` & `character-sheet-ban.png`.


