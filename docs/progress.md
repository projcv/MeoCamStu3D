# Progress Log — Méo Cam Studio

## Milestone Status

| Milestone | Scope | Sandbox Status | Windows Owner Verification | Overall Status |
|---|---|---|---|---|
| M0 | Repo skeleton; `studio:doctor`; spikes (VieNeu, faster-whisper, WebGL, FFmpeg) | PASS | PASS (Run #3 confirmed all spikes + owner approved; `av` bumped to `18.1.1`) | **Done** |
| M1 | Schemas, parser, `studio:validate`, guide export | PASS (29/29 tests) | PASS (6/6 PASS, 0 FAIL, 0 NOT RUN; owner approved `guide-cartoon-3d.md`) | **Done** |
| M2 | TTS, alignment, timeline, mix | PASS (39/39 tests + fake CLI) | PASS (4/4 PASS, 0 FAIL, 0 NOT RUN; owner approved) | **Done** |
| M3a | Character rig and character sheet | PASS (upgraded to 2D-in-3D painted head + regression test) | Script 3/3 PASS; 2 visual fixes applied (re-verified in `m3b-check.ps1`) | **Fixed (re-verified with M3b)** |
| M3b | Playwright engine; `cartoon-3d` (30s MP4) | PASS (54/54 tests + FFmpeg/ffprobe QA) | PASS & Approved by owner ("sang m4 đi"; noodle limbs + framing + GPU fixes applied) | **Done** |
| M4 | End-to-end CLI with resume/cancel; external agent guide test | PASS (63/63 tests + real FFmpeg resume/cancel tests) | PASS & Approved by owner ("Triển khai M5 đi") | **Done** |
| M5 | Web UI Editing Bench + local Fastify API/SSE server (Section 11 & 12) | PASS (67/67 tests + Vite build + live server) | Approved by owner ("tiếp tục mục M6") | **Done** |
| M6 | `stickman` skill (Canvas2D, zero core changes) | PASS (72/72 tests) | PASS (4/4 PASS, 0 FAIL, 0 NOT RUN; `792 frames`, `26.40s`, `6.22 capFps`, `0.0107s` drift, `0` Section 7 failures; owner approved + `?` ear clearance polished) | **Done** |
| M7 | Optional Gemini mode (`@meocam/llm`, `studio:idea`, `/api/gemini/generate`, Web UI panel) | PASS (78/78 tests + Vite build + `tsc --noEmit`) | PASS (`2026-12-23 16:36 +07:00`, `4/4 PASS, 0 FAIL, 0 NOT RUN`; `5/5` valid on Round 1 `maxRepairs=0` with `gemini-helium`; MP4 `3.57s`, `drift=0.004s`, `capFps=5.47`, `0` Section 7 failures; owner approved) | **Done** |
| M8 | Remotion adapter + `motion-graphic` | PASS (Vitest Remotion engine, real `@remotion/bundler`, `motion-graphic` skill + preview tests + Vite build + `tsc --noEmit`; full Windows Remotion browser render + VieNeu TTS NOT RUN in sandbox) | Pending (`scripts/windows/m8-check.ps1`) | Awaiting owner Windows run & final sign-off |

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

---

## M5 — Web UI Editing Bench & Local Fastify API/SSE Server (2026-12-23)

### M5 Deliverables Created
- **Local Fastify API & SSE Server (`apps/server`):**
  - Strictly enforces Host and Origin checks (localhost-only by default; preview host opt-in when running in AI Studio container) and confines all project/media file reads to `projects/<slug>/` with trailing `path.sep` boundary checks.
  - Project CRUD, optimistic `expectedVersion` save conflict (`409`), live draft validation + `--copy-errors` text, guide export, character & still approvals, settings (never stores or returns `GEMINI_API_KEY`), live `studio:doctor` system check, SSE job progress/log streaming, graceful cancel & cache resume, HTTP `Range` (`206`) media streaming for WAV/PNG/MP4, and startup recovery of crashed `interrupted` jobs.
  - Unified launcher (`scripts/studio.ts`) for both `pnpm studio:ui` (`127.0.0.1:4310`, auto-incrementing on collision) and AI Studio preview (`0.0.0.0:3000`).
- **Editing Bench Web UI (`apps/web`):**
  - React 19 + Tailwind CSS v4 with exact Section 11.2 Light & Dark design tokens and self-hosted Be Vietnam Pro font.
  - All 8 screens: Videos, New Video (no-API-key Copy Guide + live drop/paste validation), Editing Bench (`Script` with line numbers + red gutter + catalog ID autocomplete + per-line audio, `Stills` 9:16 contact sheet + keyboard lightbox, `Render` live SSE progress/ETA/logs + cancel/resume + built-in MP4 player), Characters, Skills, and Settings (theme toggle + system check).
  - Live 9:16 sandboxed `PreviewPane` synced with bottom duration-proportional `ShotTimeline` and keyboard shortcuts (`Space`, `←`/`→`, `Shift+←`/`Shift+→`, `Ctrl/Cmd+S`).
- **Sandbox Verification & Windows Pack:**
  - Sandbox: `npm run build` (Vite bundle + `tsc --noEmit`) **PASS**, `vitest run` **67/67 PASS** (15 files), `bun install --dry-run` **PASS**.
  - `NOT RUN` in Linux sandbox: Playwright Chromium UI E2E (`scripts/m5-ui-e2e.ts`) and full Windows browser flow (`pnpm studio:ui`).
  - Windows pack: `scripts/windows/m5-check.ps1` (strictly ASCII-safe) & `docs/test-m5.vi.md`.

---

## M6 — `stickman` Skill Added Without Changing Core (2026-12-23)

### M6 Deliverables Created
- **Skill Package (`skills/stickman/` — zero changes to `packages/*` or `apps/*`):**
  - `skill.json` (`id: "stickman"`, `engine: "playwright"`, `aspect: ["9:16"]`), `SKILL.md`, `prompt.md`, `catalog.json` (3 layered scenes: `whiteboard`, `notebook`, `street`; 3 cameras: `wide`, `medium`, `closeup`; 2 actors: `meo`, `ban`; 8 actions: `idle`, `talk`, `point`, `think`, `celebrate`, `shrug`, `run`, `wave`; 5 emotions; 4 SFX callouts).
  - Pure deterministic Canvas2D runtime (`web/scenes.mjs`, `web/stickman-rig.mjs`, `web/scene-runtime.mjs`, `web/index.html`) using shared offline Be Vietnam Pro fonts and caption layout from `packages/shared-scene`.
  - Runnable 30s Vietnamese explainer example (`examples/vi-sao-troi-xanh-30s.md`).
- **Sandbox Verification & Windows Pack:**
  - Sandbox: `vitest run` **72/72 PASS** (16 files, including `scripts/lib/stickman-skill.test.ts` covering discovery, parser, guide export, 0 Section 7 failures across all 8 shots / 3 scenes / 3 cameras, strict determinism, and unchanged-core Fastify server integration), `studio:validate` **PASS**, `compile_applet` + `lint_applet` **PASS**, `bun install --dry-run` **PASS**.
  - `NOT RUN` in Linux sandbox: Playwright Chromium Canvas2D MP4 render + real VieNeu TTS/ASR on Windows (`scripts/windows/m6-check.ps1`).
  - Windows pack: `scripts/windows/m6-check.ps1` (strictly ASCII-safe) & `docs/test-m6.vi.md`.
- **Windows Owner Verification Results (M6, `2026-12-23 15:48 +07:00`):** **PASS (4/4 PASS, 0 FAIL, 0 NOT RUN)** — core 100% unchanged (`git status --short -- packages apps` empty), `72/72` Vitest tests PASS, `studio:validate` VALID, full Playwright Canvas2D + VieNeu TTS + faster-whisper + FFmpeg render: **`792 frames`**, **`26.40s`**, **`captureFps: 6.22`**, **`avDriftSec: 0.0107s`**, **`section7Qa.failedFrames: 0`**, **`deterministicCheck.match: true`**, **`videoQa.ok: true`**. Minor polish applied immediately after approval: lifted `ban`'s thinking `?` callout cleanly above/outward of the left bunny ear in `skills/stickman/web/stickman-rig.mjs`.

---

## M7 — Optional Gemini Mode (2026-12-23)

### M7 Deliverables Created
- **Server-Side LLM Package (`packages/llm` — `@meocam/llm`):**
  - Replaceable `LlmProvider` contract + `GeminiLlmProvider` using `@google/genai@3.12.0` Interactions API (`ai.interactions.create`, `User-Agent: aistudio-build`, `store: false`, structured `response_format` JSON schema, reading `interaction.output_text`).
  - Default free-tier friendly model from env: `GEMINI_MODEL_MAIN=gemini-helium` and `GEMINI_MODEL_FAST=gemini-3.5-flash-lite` (updated in `.env.example`), with safe zero-dependency local `.env` loader (`loadDotEnvIfPresent`) that never overwrites explicit shell env vars and never logs secrets.
  - Exponential backoff retry on `429 RESOURCE_EXHAUSTED` and transient `5xx` errors; actionable Vietnamese error mapping for missing key, invalid key (`401`/`403`), retired/missing model (`404`), and quota (`429`) with automatic API key scrubbing (`sanitizeSecretsFromText`).
  - Content-addressed atomic disk cache (`.cache/llm/`, gitignored) keyed by `(model, skillId, skillVersion, channelId, catalogHash, idea)` + re-validation against current skill catalog.
  - Single-source validation loop (`generateVideoFromIdea`): serializes structured JSON to canonical `video.md`, validates with `parseVideoMarkdown()`, and runs up to **2 repair rounds** using `formatErrorsForAuthor()`.
- **CLI, Server Route & Editing Bench Integration:**
  - `pnpm studio:idea` (`scripts/idea.ts`): supports single-idea generation, `--batch-test` (5 Vietnamese ideas across `cartoon-3d` & `stickman`), `--project-dir`, and `--build` (idea → full MP4).
  - Fastify server `POST /api/gemini/generate` (`apps/server/src/app.ts`) using strictly server-side `GEMINI_API_KEY`; returns clear `503` when unset and never masks failures with fake outputs.
  - Optional **"Tạo kịch bản từ 1 dòng ý tưởng (Gemini)"** panel in `NewVideoScreen.tsx` (zero API key input fields; calls `/api/gemini/generate` via server proxy; keeps no-API-key Copy-Guide flow intact) + read-only active model display in `SettingsScreen.tsx`.
- **Automated Tests & Windows Verification Pack:**
  - `packages/llm/tests/gemini-mode.test.ts` (5 Vietnamese ideas converging in `<= 2` repairs, failure after `> 2` repairs, disk cache hits, Interactions API payload, 429 backoff retry, key scrubbing, `.env` loading).
  - Server route tests added to `apps/server/tests/studio-server.test.ts`.
  - `scripts/windows/m7-check.ps1` (strictly ASCII-safe PowerShell 5.1) & `docs/test-m7.vi.md`.
- **Windows Owner Verification Results (M7, `2026-12-23 16:36 +07:00`):** **PASS (4/4 PASS, 0 FAIL, 0 NOT RUN)** — `pnpm build` + `78/78` Vitest tests PASS, `GEMINI_API_KEY` verified cleanly (redacted), live `gemini-helium` 5-idea batch **5/5 valid on Round 1 (`maxRepairs=0`)**, live Idea → Full MP4 (`stickman`): `out.mp4` OK (`1080x1920`, `30 fps`, `3.5667s`, `avDriftSec: 0.004s`, `captureFps: 5.47`, `section7Qa.failedFrames: 0`, `videoQa.ok: true`). Two small post-M7 polish tweaks applied before M8: `--no-cache` now refreshes `.cache/llm/` on valid results, and `GENERATED_VIDEO_DRAFT_JSON_SCHEMA` enforces `minItems: 5` shots for richer 25–38s scripts.

---

## M8 — Remotion Adapter + `motion-graphic` Skill (2026-12-23)

### M8 Deliverables Created
- **Remotion Render Adapter (`packages/render/src/remotion-engine.ts` + `engine-factory.ts`):**
  - Implements the exact same `RenderEngine` interface (`name = "remotion"`) consuming the exact same `video.md` → `words.json` / `palette.json` / `mix.wav` project format with zero format forks.
  - Bundles `skills/<skillId>/remotion/index.tsx` via `@remotion/bundler@4.0.551` with content-addressed SHA-256 disk caching under `.cache/remotion/`.
  - Automatically detects and reuses Playwright's local Chromium executable (`browserExecutable` + auto `chromeMode`) so Windows does not download a redundant browser binary.
  - Supports `stills()`, chunked resumable frame capture via `@remotion/renderer@4.0.551` (`renderFrames` + `onFrameBuffer` + `render/chunks.json`), instant `AbortSignal` -> Remotion `makeCancelSignal()` cancellation, double-render deterministic SHA-256 verification, and FFmpeg/ffprobe MP4 QA.
  - Engine dispatch wired via `createRenderEngineForSkill(skill.manifest.engine)` across `runProjectBuild()`, `scripts/render.ts`, and `apps/server/src/studio-service.ts`.
- **`motion-graphic` Skill Package (`skills/motion-graphic/`):**
  - `skill.json` (`engine: "remotion"`, `version: "1.0.0"`, `aspect: ["9:16"]`, `needsVoice: true`), `catalog.json`, `SKILL.md`, `prompt.md`.
  - 5 animated vertical 1080×1920 chart scenes in React/SVG (`kpi_card`, `bar_chart`, `line_chart`, `donut_chart`, `comparison_split`) with deterministic number extraction (`chart-data.ts`), camera zoom, `meo`/`ban` host corner badges, SFX shockwave accents, and offline bundled `@fontsource/be-vietnam-pro` Vietnamese word-by-word captions.
  - Lightweight deterministic Canvas2D live preview (`web/index.html` + `web/preview-runtime.mjs`) so `motion-graphic` projects scrub smoothly inside the Editing Bench 9:16 Preview Pane.
  - Runnable 30s Vietnamese chart example (`examples/ngu-du-giac-bieu-do-30s.md`).
- **Automated Tests & Windows Verification Pack:**
  - `packages/render/tests/remotion-engine.test.ts` (engine dispatch, stills, mid-render cancel + chunked resume, FFmpeg/ffprobe MP4 QA, and real `@remotion/bundler` Webpack compilation of `skills/motion-graphic/remotion/index.tsx`).
  - `scripts/lib/motion-graphic-skill.test.ts` (skill discovery, example validation, guide export, deterministic chart spec & caption layout, Editing Bench API & preview asset serving).
  - `scripts/windows/m8-check.ps1` (strictly ASCII-safe PowerShell 5.1, offline no-API-key mode) & `docs/test-m8.vi.md`.





