# Progress Log — Méo Cam Studio

## Milestone Status

| Milestone | Scope | Sandbox Status | Windows Owner Verification | Overall Status |
|---|---|---|---|---|
| M0 | Repo skeleton; `studio:doctor`; spikes (VieNeu, faster-whisper, WebGL, FFmpeg) | PASS | PASS (Run #3 confirmed all spikes + owner approved; `av` bumped to `18.1.1`) | **Done** |
| M1 | Schemas, parser, `studio:validate`, guide export | PASS (29/29 tests) | Pending (`scripts/windows/m1-check.ps1`) | Awaiting owner Windows run & approval |
| M2 | TTS, alignment, timeline, mix | Not started | — | Pending |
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

## M1 — Schemas, Parser, `studio:validate`, Guide Export (2026-12-23)

### Deliverables Created
- **`packages/schema`**:
  - `slug.ts`: safe ASCII Vietnamese slug (`đ`/`Đ` -> `d`, NFD diacritics stripped, collision `-2`/`-3` suffix, path traversal guard `isSafeSlug`).
  - `schemas.ts`: Zod 4 (`4.6.7`) single-source schemas for skills, catalogs (including `cameraAngles`), channels, character profiles, palettes, `project.json`, `script.json`, `say.json`, `shots.json` (mutual-exclusion refinement for `from` vs `durationSec`), `job.json`, and `ValidationDiagnostic`.
  - `json-schema.ts`: `exportAllJsonSchemas()` exporting JSON Schema Draft 2020-12 via `z.toJSONSchema`.
- **`packages/parser`**:
  - `loaders.ts`: `loadSkills()` (scans `skills/*/skill.json`, disables invalid skills with reason without crashing), `loadChannel()` / `loadChannels()`.
  - `dialogue.ts`: parses `[display|spoken]` (enforcing single-word display side), `{tts: ...}` (spoken-only `[cue]`), `{sfx: ...}`, `{emotion: ...}`, `{action: ...}` (with optional `actor.id` targeting and end-of-line clamping to last display word).
  - `parser.ts`: safe YAML (`yaml@2.9.1`, `schema: "core"`, `customTags: []`) with `LineCounter` exact 1-based line numbers; normalizes BOM, CRLF, Unicode NFC, smart quotes, outer ```` ```markdown ```` fences; multi-error collection with Levenshtein nearest-valid suggestions (`suggest.ts`); carry-over rules for `scene`, `camera`, `actor` (`actor: none`); Section 7 viewing-angle validation; Section 9.4 content warnings; `formatErrorsForAuthor()` ("Copy errors").
  - `guide.ts`: dynamic Vietnamese authoring guide generator (`generateAuthorGuide`) per Section 9.1.
- **Examples & CLIs**:
  - `skills/cartoon-3d/examples/meo-di-hoc-muon.md` (0-error, 0-warning runnable example) and `broken-sample.md` (11-error line-number test fixture).
  - `pnpm studio:validate <file> [--json] [--copy-errors]` (`scripts/validate.ts`).
  - `pnpm studio:guide <skillId> --channel meo-cam [--out <file>]` (`scripts/guide.ts`).
- **Tests & Windows Verification**:
  - `packages/schema/tests/schema.test.ts` (6 tests), `packages/parser/tests/parser.test.ts` (7 tests), plus M0 regressions (total 29/29 tests).
  - `scripts/windows/m1-check.ps1` (ASCII-safe PowerShell 5.1) and `docs/test-m1.vi.md`.

### Sandbox Verification Results (Linux, Node v22.24.0)

| Check | Result | Measured Output / Notes |
|---|---|---|
| `pnpm install` (added `yaml@2.9.1`) | PASS | `pnpm-lock.yaml` updated, supply-chain policies passed |
| `pnpm typecheck` (`tsc --noEmit`) | PASS | 0 errors |
| `pnpm test` (`vitest@4.1.12`) | PASS | 7 test files, 29/29 tests passed |
| `pnpm studio:validate skills/cartoon-3d/examples/meo-di-hoc-muon.md` | PASS | `VALID` — 7 shots, 5 lines, 55 words, ~21.17s, 0 errors, 0 warnings |
| `pnpm studio:validate skills/cartoon-3d/examples/broken-sample.md` | PASS (expected fail) | `INVALID` (exit 1) — reported all 11 errors at exact lines `6, 12, 13, 14, 15, 17, 21, 23, 25` with suggestions |
| `pnpm studio:guide cartoon-3d --channel meo-cam` | PASS | Generated full Vietnamese guide ending with `Ý tưởng của video: ` |
| `workers/asr` `uv sync` (`av==18.1.1`) | NOT RUN | Sandbox lacks `uv`; verified by `scripts/windows/m1-check.ps1` on Windows |

### Windows Owner Verification Results (M1)
- **Status:** Pending owner run of `scripts/windows/m1-check.ps1`.
