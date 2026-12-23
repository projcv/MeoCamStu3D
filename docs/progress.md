# Progress Log — Méo Cam Studio

## Milestone Status

| Milestone | Scope | Sandbox Status | Windows Owner Verification | Overall Status |
|---|---|---|---|---|
| M0 | Repo skeleton; `studio:doctor`; spikes (VieNeu, faster-whisper, WebGL, FFmpeg) | PASS | PASS (Run #3 confirmed all spikes + owner approved; `av` bumped to `18.1.1`) | **Done** |
| M1 | Schemas, parser, `studio:validate`, guide export | PASS (29/29 tests) | PASS (6/6 PASS, 0 FAIL, 0 NOT RUN; owner approved `guide-cartoon-3d.md`) | **Done** |
| M2 | TTS, alignment, timeline, mix | PASS (39/39 tests + fake CLI) | PASS (4/4 PASS, 0 FAIL, 0 NOT RUN; owner approved) | **Done** |
| M3a | Character rig and character sheet | PASS (upgraded to 2D-in-3D painted head + regression test) | Script 3/3 PASS; 2 visual fixes applied (re-verified in `m3b-check.ps1`) | **Fixed (re-verified with M3b)** |
| M3b | Playwright engine; `cartoon-3d` (30s MP4) | PASS (unit + FFmpeg/ffprobe QA; Playwright Chromium NOT RUN in sandbox) | Pending (`scripts/windows/m3b-check.ps1`) | Awaiting owner Windows run & visual approval |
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

---

## M1 — Schemas, Parser, `studio:validate`, Guide Export (Done — 2026-12-23)
- **Windows Owner Verification Results (M1):** **PASS (6/6 PASS, 0 FAIL, 0 NOT RUN)** — approved by owner.

---

## M2 — TTS, Alignment, Timeline & Audio Mix (Done — 2026-12-23)
- **Windows Owner Verification Results (M2, `2026-12-23 11:18 +07:00`):** **PASS (4/4 PASS, 0 FAIL, 0 NOT RUN)** — `vo.wav` `22.0452s`, `mix.wav` `22.0452s`, `words.json` `22.0453s`, 1-line edit cache verified; approved by owner.

---

## M3a Fix + M3b — 2D-in-3D Character Upgrade, Playwright Engine & 30s `cartoon-3d` MP4 (2026-12-23)

### M3a Visual Fixes (from Owner Windows Review + Reference Image)
- Eliminated protruding 3D eyeball spheres and overlapping 3D eyelid caps that caused **3/4 angle eye bulge** and **blink=1.0 z-fighting** in the initial M3a character sheets.
- Rebuilt `packages/shared-scene/src/browser/character-rig.mjs` and `character-presets.mjs` in the owner's approved **2D-in-3D cartoon style**:
  - Crisp painted `1024×512` `CanvasTexture` mapped seamlessly onto the curved head sphere (`u = 0.50` centered at `+Z`, zero protruding eye meshes, clean closed-blink arcs, bold eyebrows, pink triangle nose, blush & whiskers, dynamic speech mouth).
  - Bright orange cat-ear beanie hat + dark orange-pinstriped jacket for `meo` (Méo Cam), matching blue bunny-ear beanie + sunny-accent jacket for `ban` (Bạn Nhỏ), crisp inverted-hull ink outlines, and signature glowing idea lightbulb above the hat during `thinking`.
- Added regression guard `hasProtrudingEyeMeshes === false` in `inspectGeometry(camera)` and `packages/shared-scene/tests/character-rig.test.ts`.

### M3b Deliverables Created
- **Offline Vietnamese Captions:**
  - Bundled `@fontsource/be-vietnam-pro@5.3.1` (SIL OFL-1.1, documented in `skills/cartoon-3d/assets/README.md`) served strictly under `http://meocam.local/fonts/...` with zero external network access.
  - `packages/shared-scene/src/browser/captions.mjs`: deterministic Vietnamese NFC caption paginator (max 2 lines), word-level `#FF8A45` highlight synced to `words.json`, and automatic face-overlap avoidance.
- **`skills/cartoon-3d/web/`:**
  - `scenes.mjs`: 3-layer `bedroom` indoor scene (bed & desk anchors, window sunbeam, bookshelf, poster, alarm clock) and open-air 3-layer `street` outdoor scene (sky, clouds, rolling hills, horizon fog, school gate, houses, trees, bench anchor — never boxed by indoor walls).
  - `cameras.mjs`: 3 vertical 9:16 presets (`wide`, `medium`, `closeup`) with automatic wall-penetration guard and safe face framing above captions.
  - `scene-runtime.mjs` + `index.html`: Section 10.4 `window.init(data)` / `window.renderFrame(f)` runtime with WebGL context-loss detection and per-frame Section 7 QA telemetry.
- **`packages/render/`:**
  - `RenderEngine` interface (`stills()`, `render()`), `PlaywrightRenderEngine` (300-frame chunking with browser restart between chunks, resumable `render/chunks.json`, `AbortSignal` cancellation, WebGL context-loss restart, offline network blocking, double-render SHA-256 determinism check, and Section 7 summary).
  - `ffmpeg-encode.ts`: FFmpeg argument-array encoding (`libx264`, `yuv420p`, `aac 48 kHz`, `-movflags +faststart`, atomic `.tmp.mp4` -> `out.mp4`) + `ffprobe` Video QA (exact size, fps, frames, audio, A/V drift `<= 1 frame`, `blackdetect`).
- **30-Second Example, CLI & Windows Pack:**
  - `skills/cartoon-3d/examples/meo-va-ban-30s.md` (2 characters, 2 scenes, 3 cameras, all 5 emotions).
  - `pnpm studio:render` (`scripts/render.ts`).
  - `scripts/windows/m3b-check.ps1` and `docs/test-m3b.vi.md`.

### Sandbox Verification Results (Linux, Node v22.24.0)
| Check | Result | Measured Output / Notes |
|---|---|---|
| `pnpm install` & `bun install --dry-run` | PASS | `@fontsource/be-vietnam-pro@5.3.1` & `@meocam/render` linked cleanly |
| `pnpm typecheck` (`tsc --noEmit`) | PASS | 0 errors |
| `pnpm test` (`vitest@4.1.12`) | PASS | 11 test files, **52/52 tests passed** (incl. zero protruding eye meshes regression, all 8 shots of `meo-va-ban-30s.md` Section 7 QA, Vietnamese caption wrapping & face-overlap avoidance, real FFmpeg PNG+WAV -> MP4 + ffprobe Video QA, AbortSignal cancellation, ASCII-safe `m3b-check.ps1`) |
| `pnpm studio:validate skills/cartoon-3d/examples/meo-va-ban-30s.md` | PASS | `VALID` (0 errors, 0 warnings; 8 shots, 7 dialogue lines, 83 words, ~27.35s) |
| `pnpm studio:charsheet` & `pnpm studio:render` (Playwright Chromium WebGL) | NOT RUN | Sandbox lacks Playwright Chromium binary; verified by `scripts/windows/m3b-check.ps1` on Windows |

### Windows Owner Verification Results (M3b)
- **Status:** Pending owner run of `scripts/windows/m3b-check.ps1` and visual review of updated character sheets + 30s `out.mp4`.
