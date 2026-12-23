# Progress Log — Méo Cam Studio

## Milestone Status

| Milestone | Scope | Sandbox Status | Windows Owner Verification | Overall Status |
|---|---|---|---|---|
| M0 | Repo skeleton; `studio:doctor`; spikes (VieNeu, faster-whisper, WebGL, FFmpeg) | PASS | PASS (Run #3 confirmed all spikes + owner approved; `av` bumped to `18.1.1`) | **Done** |
| M1 | Schemas, parser, `studio:validate`, guide export | PASS (29/29 tests) | PASS (6/6 PASS, 0 FAIL, 0 NOT RUN; owner approved `guide-cartoon-3d.md`) | **Done** |
| M2 | TTS, alignment, timeline, mix | PASS (39/39 tests + fake CLI) | PASS (4/4 PASS, 0 FAIL, 0 NOT RUN; owner approved) | **Done** |
| M3a | Character rig and character sheet | PASS (upgraded to 2D-in-3D painted head + regression test) | Script 3/3 PASS; 2 visual fixes applied (re-verified in `m3b-check.ps1`) | **Fixed (re-verified with M3b)** |
| M3b | Playwright engine; `cartoon-3d` (30s MP4) | PASS (54/54 tests + FFmpeg/ffprobe QA) | PASS & Approved by owner ("sang m4 đi"; noodle limbs + framing + GPU fixes applied) | **Done** |
| M4 | End-to-end CLI with resume/cancel; external agent guide test | PASS (unit + integration + real FFmpeg resume/cancel tests; Playwright Chromium NOT RUN in sandbox) | Pending (`scripts/windows/m4-check.ps1`) | Awaiting owner Windows run & approval |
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

## M3a & M3b — 2D-in-3D Character Rig (Noodle Limbs), Playwright Engine & 30s `cartoon-3d` MP4 (Done — Owner Approved)
- Delivered 2D-in-3D painted head texture (zero protruding eye meshes, zero blink z-fighting), 2.5D rubber-hose noodle limbs (`noodleArms`/`noodleLegs`), flat 2D jacket torso, widened `ban` bunny-ear lightbulb clearance, offline `@fontsource/be-vietnam-pro@5.3.1` Vietnamese captions, 3-layer `bedroom` & open-air `street` scenes, `--use-gl=angle` hardware WebGL Playwright engine, and 100% frame-sweep QA regression tests.
- Owner approved M3b and instructed proceeding to **M4**.

---

## M4 — End-to-End CLI with Resume, Cancel & External-Agent Guide Loop (2026-12-23)

### M4 Deliverables Created
- **Guide & No-API-Key Repair Loop (Section 9.1 & 9.3):**
  - Added `ban` to `channels/meo-cam/channel.json` voices so exported `guide-cartoon-3d.md` includes `meo`, `ban`, and `narrator`.
  - Upgraded `formatErrorsForAuthor()` (`pnpm studio:validate ... --copy-errors`) to include exact valid catalog IDs and rule reminders for any category with errors so external AI chats (ChatGPT / Claude / Gemini web, no API key) converge within `<= 2` rounds.
- **Job Lifecycle Manager (`packages/pipeline/src/job-manager.ts`):**
  - Exclusive PID project lock (`<projectDir>/.lock.json`) preventing concurrent corruption.
  - Automatic stale-PID detection & crash recovery: transitions dead running jobs (`voicing`, `aligning`, `rendering`) to `interrupted` cleanly.
  - Crash-safe append-only timestamped run logs under `projects/<slug>/logs/` (Section 8).
  - Disk space, RAM, and `skillVersion` mismatch preflight checks (warns without ever rewriting `skillVersion` silently).
  - Added `AbortSignal` graceful cancellation to `runAudioPipeline` (preserves completed TTS/ASR caches and marks `job.json` as `cancelled`).
- **Unified Production Orchestrator & CLIs:**
  - `packages/render/src/project-pipeline.ts` (`runProjectBuild`) shared by CLI, tests, and future M5 Web UI.
  - `pnpm studio:build` (`scripts/build.ts`): full no-API-key end-to-end CLI with `SIGINT`/`SIGTERM` graceful cancel, crash recovery, audio/stills/chunk resume, logs, and `--json`.
  - `pnpm studio:status` (`scripts/status.ts`): inspects single or all projects and recovers stale interrupted runs.
- **Automated Tests & Windows Verification Pack:**
  - `packages/pipeline/tests/job-manager.test.ts`
  - `packages/render/tests/m4-resume-cancel.test.ts`
  - `packages/parser/tests/guide-agent-loop.test.ts`
  - `scripts/windows/m4-check.ps1` (ASCII-safe PowerShell 5.1; tests no-API-key mode, guide/copy-errors, real Windows `taskkill` mid-render, `studio:status` `interrupted` recovery, and chunk/audio cache resume).
  - `docs/test-m4.vi.md`

