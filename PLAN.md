# PLAN: Méo Cam Studio — code-driven cartoon video tool

Last updated 2026-12-23. Single user (the owner), runs locally, first target channel: **Méo Cam Studio**.

---

## 0. Rules for the building agent

1. Talk to the owner in **Vietnamese**. Code, comments, commits and docs are in English. All UI text and video content are in Vietnamese.
2. Work milestone by milestone (section 14). Stop after each one, report, and wait for approval.
3. Do not change the stack in section 3 on your own. Write the proposal in `docs/decisions.md` and ask.
4. Read the documentation for the pinned version of a library before using it. Do not guess APIs. Code samples in this plan are untested.
5. Pin exact versions. Commit `pnpm-lock.yaml` and `uv.lock`.
6. Every milestone ships with tests and an update to `docs/progress.md`. Never report a check as passed unless you ran it.
7. Never commit keys, models, voices or rendered videos. Do not push unless asked.
8. Create `AGENTS.md` from this section at M0.
9. Fix bugs in core or in the skill, with a regression test. Never patch a single video's output.

10. **There is only one plan: this file.** No V1/V2 files, "phase 2" appendices, addenda or changelog sections that override earlier text. When the owner adds or changes something:
    - Find every affected part (scope, stack, folders, formats, UI, errors, milestones, tests) and rewrite it in place.
    - Remove the replaced text. Two rules for the same thing must never coexist.
    - Check names, ids, commands, section numbers and cross-references stay consistent.
    - If the change contradicts an existing decision, ask before editing.
    - If built code is affected, list the files to change and update them in the same task.
    - History lives in git, not in this document.

11. **Start from an empty folder.** Do not reuse code from any earlier build of this project.
12. Before starting, confirm you are reading this file: it has section 18. If your copy does not, stop and ask for it.

## 1. Goal and scope

**Main flow:** import `video.md` → validate → review script → synthesize voice → align words → review stills → render MP4.

**Optional (M7):** Gemini writes the project from a one-line idea. Only this mode needs an API key.

**Out of scope:** login, roles, cloud, payments, license server, installer, Electron, database server, auto-publishing.

**Defaults:** 1080×1920, 30 fps, H.264 `yuv420p`, AAC 48 kHz, Vietnamese.

**Success:** the owner turns a valid `video.md` into a finished video using only the UI, and can fix any single line or shot without redoing the rest.

## 2. Architecture principles

- **Files are the source of truth.** One folder per video, editable by hand.
- **External authors produce data, never code.** Scene, character and camera code lives in skills.
- **One skill per genre.** Adding a skill does not change core.
- **Deterministic.** A frame is a pure function of (project data, frame number, seed). No `Date.now()`, no unseeded random, no state accumulated between frames.
- **Every step is re-runnable** and cached by a hash of its inputs.
- **Replaceable providers:** `TtsProvider`, `AlignProvider`, `RenderEngine`, `LlmProvider`.
- **Preview equals render.** The UI preview runs the same scene code as the renderer.

```mermaid
flowchart LR
    MD[video.md] --> PA[Parser] --> PR[Project JSON]
    G[Gemini, optional] --> PR
    UI[Web UI] <--> API[Local server]
    API --> PA
    PR --> TTS[VieNeu worker] --> AL[faster-whisper worker] --> TL[Timeline builder]
    PR --> TL --> R[Render engine]
    S[skills + channel] --> R
    R --> FF[FFmpeg] --> OUT[out.mp4]
```

## 3. Stack

| Area | Choice | Notes |
|---|---|---|
| Core | TypeScript (strict), Node.js 25, pnpm workspace | Owner's choice. Not LTS and past end of life. No bundled corepack: install pnpm with `npm i -g`. If a dependency fails on 25, report it and propose Node 24 LTS |
| Server | Fastify, Server-Sent Events for progress | Binds `127.0.0.1` only |
| UI | Vite, React, Tailwind CSS, shadcn/ui (Radix), TanStack Query, CodeMirror 6, lucide-react | Section 11 |
| Validation | Zod, exported to JSON Schema | One schema source |
| TTS | VieNeu-TTS v3 Turbo, `vieneu==3.7.1` | Local, ONNX on CPU |
| Alignment | faster-whisper `medium`, `word_timestamps=True` | |
| Python | 3.12 via `uv` | Verify at M0; fall back to 3.11 and record why |
| Renderer | Playwright Chromium + Three.js / Canvas2D | |
| Extra renderers | Remotion, HyperFrames | Later, as adapters |
| Media | FFmpeg and ffprobe | |
| LLM (optional) | Gemini API via `@google/genai`, structured output | |
| Job state | `job.json` with atomic writes | One job at a time |

**Target machine:** the owner's Windows PC, Intel Core i5-13420H (8 cores), 32 GB RAM, Intel UHD integrated graphics only, about 142 GB free on C:. Node v25.0.0 and uv 0.13.14 are installed.

- Build for this machine, not for the agent's sandbox. Do not adapt to a sandbox port or RAM limit.
- TTS and alignment run on CPU. Keep rendering light: simple toon shading, minimal post effects, until measured fps justifies more.
- Checks the sandbox cannot run are reported as `not run`, with a Windows script for the owner.
- Never hard-code path separators.

## 4. Reference repositories

| Repository | Use | License |
|---|---|---|
| https://github.com/pnnbao97/VieNeu-TTS | TTS | Apache 2.0 |
| https://github.com/SYSTRAN/faster-whisper | Alignment | MIT |
| https://github.com/mrdoob/three.js | 3D | MIT |
| https://github.com/pmndrs/postprocessing | Post effects | Zlib |
| https://github.com/microsoft/playwright | Frame capture | Apache 2.0 |
| https://github.com/shadcn-ui/ui | UI components | MIT |
| https://github.com/googleapis/js-genai | Gemini SDK (M7) | Apache 2.0 |
| https://github.com/remotion-dev/remotion | Extra engine | Own license; free for individuals |
| https://github.com/heygen-com/hyperframes | Extra engine | Check at integration |
| https://github.com/WinkLore/cartoon-shorts-kit | 2D characters in a 3D world | MIT |
| https://github.com/artemnovitckii/claude-animation-skills | Low-poly, voxel, flat, stick figure | MIT |
| https://github.com/doorlessai/stickman-video-director | Stickman workflow reference | MIT |

The last three are written for an agent that codes each video. Borrow techniques and templates and repackage them as skills (section 6). Do not depend on image-generation models. For any copied code, record URL, commit SHA and license in `THIRD_PARTY.md`.

## 5. Folder layout

```text
meocam-studio/
├── AGENTS.md
├── .env                    # optional, gitignored
├── apps/{server,web}/
├── packages/
│   ├── schema/             # Zod + JSON Schema
│   ├── parser/             # video.md -> project JSON
│   ├── pipeline/           # steps, cache, jobs
│   ├── timeline/           # words -> frames
│   ├── render/             # engine adapters, FFmpeg
│   ├── shared-scene/       # camera, easing, captions, rig
│   └── llm/                # M7
├── workers/{tts,asr}/
├── skills/{_template,cartoon-3d,...}/
├── channels/meo-cam/
├── projects/<slug>/        # gitignored
├── voices/  models/        # gitignored
└── docs/
```

## 6. Skills

```text
skills/cartoon-3d/
├── skill.json      # manifest
├── SKILL.md        # what the genre is, for humans and agents
├── prompt.md       # writing and shot rules
├── catalog.json    # valid ids + one-line description each
├── web/            # init(data), renderFrame(f)
├── assets/         # fonts, sfx, music + source and license
├── examples/       # at least one runnable video.md
└── tests/
```

```json
{
  "id": "cartoon-3d",
  "name": "Hoạt hình 2D trong thế giới 3D",
  "version": "1.0.0",
  "schemaVersion": 1,
  "engine": "playwright",
  "aspect": ["9:16"],
  "needsVoice": true,
  "duration": { "min": 15, "max": 90 }
}
```

Core scans `skills/*/skill.json`. An invalid manifest disables that skill and shows the reason; the app keeps running.

| id | Genre | Engine | When |
|---|---|---|---|
| `cartoon-3d` | Story, 2D characters in 3D world | Playwright | M3 |
| `stickman` | Stick-figure explainer / story | Playwright (Canvas2D) | M6 |
| `motion-graphic` | Charts, diagrams | Remotion | M8 |
| `flat-explainer` | Flat science explainer | Playwright | Later |
| `lowpoly` | Low-poly / voxel 3D | Playwright | Later |
| `visual-only` | No narration | HyperFrames | Later |

## 7. Channel: Méo Cam Studio

```text
channels/meo-cam/
├── channel.json    # default skill, voices, aspect, duration
├── style.md        # audience, tone, allowed and banned topics
├── characters/     # one profile per recurring character
├── palette.json    # video colors, fonts, caption style
└── brand/          # logo, intro, outro, jingle
```

**The owner must supply** audience, topics, characters and typical length. Do not invent them. Until supplied, use files clearly marked `PLACEHOLDER`.

### Mandatory visual standards

| Area | Requirement | Check |
|---|---|---|
| Face | Eyes, nose, mouth correctly placed at every allowed angle; blinking and mouth movement | Character sheet: every angle × emotion, approved by owner |
| Set | At least 3 depth layers, no large empty areas | Approved reference still per scene |
| Interaction | Hands and feet meet anchor points; no clipping or floating | Objects declare `anchor`; test hand-to-anchor distance |
| Camera | No wall penetration, no cropped head, no covered face | Face bounds inside safe area on every frame |
| Captions | Correct Vietnamese diacritics, max 2 lines, never over a face | Automated bounds test |

**Character construction:** the face is part of the head (texture or child meshes), never a free-floating overlay. Each character declares allowed viewing angles; the parser rejects camera presets that break them.

## 8. Project format

```text
projects/<slug>/
├── source.md        # imported file, unchanged
├── project.json     # channelId, skillId, skillVersion, fps, size, voices, seed
├── script.json      # lines
├── say.json         # display -> spoken overrides
├── shots.json       # shots anchored to lines and words
├── audio/           # per-line wav, vo.wav, words.json, mix.wav
├── stills/
├── job.json
├── logs/
└── out.mp4
```

```json
{ "lines": [ { "id": "l1", "speaker": "meo", "text": "Sáng nay Mèo ngủ quên mất rồi." } ] }
```

```json
{ "shots": [ {
  "id": "s1",
  "from": { "line": "l1", "word": 0 },
  "durationSec": null,
  "scene": "bedroom",
  "camera": "wide",
  "actors": [ { "id": "meo", "slot": "center", "action": "sleep", "emotion": "calm" } ],
  "events": [ { "line": "l1", "word": 0, "type": "sfx", "id": "alarm" } ]
} ] }
```

- `word` is a zero-based index into the **display** text split on whitespace, after markers are removed.
- A shot without dialogue has `from: null` and a required `durationSec`.
- No frame numbers in project files. `timeline` converts: `frame = round(seconds × fps)`.
- A shot lasts until the next one starts.

## 9. Authoring: `video.md`

### 9.1 Export the guide

**Copy guide** button, or `pnpm studio:guide <skillId> --channel meo-cam`. Generated from the skill and channel, never hand-written. Contents: the role ("return only the content of `video.md`"), grammar, a full example, content rules (9.4), channel style and characters, valid ids with descriptions, voices, duration limits, `skillVersion`, and a final blank `Ý tưởng của video:`.

### 9.2 Grammar

```markdown
---
title: Mèo đi học muộn
skill: cartoon-3d
skillVersion: 1.0.0
channel: meo-cam
voices:
  meo: <voice id>
---

## Cảnh 1
scene: bedroom
camera: wide
actor: meo | center | sleep | calm

> meo: Sáng nay Mèo ngủ quên mất rồi. {sfx: alarm}

## Cảnh 2
camera: closeup
actor: meo | center | jump | surprised

> meo: {emotion: scared} Chết rồi, muộn học mất thôi!

## Cảnh 3
scene: street
duration: 2
actor: meo | left | run | scared
```

- Front matter is YAML, parsed in safe mode.
- `##` starts a shot.
- `scene` and `camera` carry over from the previous shot when omitted.
- `actor: id | slot | action | emotion`. If a shot has any `actor` line, its lines **replace** the whole cast; with none, the cast carries over. `actor: none` empties it.
- Lines starting with `> speaker:` are dialogue. Every speaker needs an entry in `voices`. A narrator need not appear on screen.
- `duration:` (seconds) is required for a shot without dialogue and forbidden otherwise.
- `{sfx: id}`, `{emotion: id}`, `{action: id}` fire on the **next** word, or on the last word if at line end. `{emotion}` and `{action}` apply to the speaker; `{action: meo.wave}` targets another actor.
- `[2026|hai nghìn không trăm hai mươi sáu]` displays the left part and speaks the right. The left part must be a single word.
- `{tts: cười}` inserts the VieNeu cue `[cười]` into the spoken text only.

### 9.3 Parser behaviour

- Normalize to Unicode NFC, accept BOM and CRLF, normalize smart quotes in keys.
- Tolerate a whole file wrapped in a ```` ```markdown ```` fence (common in chat output).
- Never guess ids. Report every error at once, with line number, bad value and nearest valid value.
- **Copy errors** button produces text to send back to the author.
- Unknown keys are errors. Nothing in the file is ever executed.

### 9.4 Content rules

- A user-supplied script is kept word for word.
- One dialogue line = one sentence, one speaker, ideally ≤ 18 words.
- The first line is a hook understood within about 3 seconds.
- Estimate 3.3 words per second; re-measure from real audio.
- Aim for 2–5 seconds per shot and change framing between adjacent shots.
- Emotion and action match the line.
- No invented figures; mark facts that need checking.
- No copyrighted characters, scripts or music.

Errors block the import. Length and pacing issues are warnings.

## 10. Audio, timeline, render

### 10.1 TTS worker

A long-lived Python process, one JSON message per line on stdin/stdout.

```python
from vieneu import Vieneu
tts = Vieneu(mode="v3turbo")
voices = tts.list_preset_voices()
audio = tts.infer("Xin chào.", voice=voice_id)
tts.save(audio, "line-001.wav")
```

- Set `PYTHONUTF8=1`. Keep stdout for protocol only; all logs go to stderr.
- Each message has a request id and a timeout. Restart a dead worker once, then fail the step.
- One file per line, cached by hash(spoken text, voice, model version, settings, take).
- After synthesis check: file exists, not silent, not clipped, duration plausible for the word count. Retry up to 2 times with a new take.
- **Regenerate** in the UI creates a new take and keeps the old one.
- Voice cloning only with the owner's voice or with consent.

### 10.2 Alignment

- Run faster-whisper on each line's wav. It transcribes, so its words may differ from the script.
- Align its output to the **spoken** tokens with sequence alignment; interpolate unmatched tokens; flag lines below a match threshold.
- Map spoken tokens back to display tokens (one display token may span many spoken ones).
- Captions always use the script text.

### 10.3 Audio mix

Concatenate lines with 0.2–0.4 s pauses into `vo.wav`. Trim excess silence without cutting consonants. Mix voice, SFX and ducked music to 48 kHz, normalize to about −14 LUFS with true peak below −1 dB.

### 10.4 Engine contract

```ts
interface RenderEngine {
  stills(project: Project, frames: number[]): Promise<string[]>;
  render(project: Project, opts: { signal: AbortSignal; onProgress(p: number): void }): Promise<string>;
}
```

Playwright skills expose `await init(data)` and `await renderFrame(f)`.

- Before the first frame, await all assets and `document.fonts.ready`.
- Particles and animation are computed from `f`, so any frame can be rendered alone.
- Render in chunks (for example 300 frames), restart the browser between chunks, resume from the last finished chunk.
- Handle WebGL context loss by restarting the chunk.
- Encode to a temp file, then rename.
- Verify with ffprobe: size, fps, frame count, audio present, A/V difference ≤ 1 frame.
- Call FFmpeg with an argument array, never a shell string.

## 11. UI design

### 11.1 Direction

An **editing bench** for one creator: calm, dense, fast. The video preview is the hero. Accent comes from the channel name ("cam" = orange). No marketing page, no decorative gradients, no wall of identical cards.

### 11.2 Tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#EEF0F3` | `#171A21` | App background |
| `--surface` | `#FFFFFF` | `#20242D` | Panels |
| `--ink` | `#1B1F27` | `#E8EAEF` | Text |
| `--muted` | `#596070` | `#A2A9B8` | Secondary text |
| `--accent` | `#F26B1D` | `#FF8A45` | Primary action, playhead. Text on it is `#1B1F27` |
| `--ok` | `#0F766E` | `#3CC4B4` | Done |
| `--danger` | `#B4232F` | `#FF7A82` | Errors |

- Font: **Be Vietnam Pro**, self-hosted (works offline, full Vietnamese). Editor: JetBrains Mono.
- Type scale 12 / 14 / 16 / 20 / 28. Spacing on a 4 px grid. Radius 6 px for controls, 10 px for panels.
- Borders separate panels; shadows only for overlays. Motion 120–180 ms, in response to actions; respect reduced motion.

### 11.3 Layout

```text
┌──────┬──────────────────────────────────┬────────────────┐
│ Rail │ Title        Step bar    [Action]│                │
│ 64px ├──────────────────────────────────┤  9:16 preview  │
│      │                                  │                │
│      │   Workspace (depends on step)    │  play / scrub  │
│      │                                  │  safe-area ⊞   │
│      ├──────────────────────────────────┴────────────────┤
│      │ Timeline: shots sized by duration, voice wave     │
└──────┴───────────────────────────────────────────────────┘
```

The **shot timeline** is the signature element: blocks sized by real duration, colored by state (draft, voiced, approved, error). Click to select a shot and seek. It shares selection with the editor and preview.

Rail: Videos, New, Characters, Skills, Settings.

### 11.4 Screens

1. **Videos:** grid of 9:16 thumbnails with title, length, state. Search, duplicate, open folder, delete with confirmation.
2. **New:** choose skill and channel, **Copy guide**, then paste or drop `video.md`.
3. **Script:** CodeMirror with highlighting and id autocomplete; errors inline and listed; per-line play, regenerate, voice picker.
4. **Stills:** contact sheet, one still per shot; approve all or flag a shot; large view with arrow keys.
5. **Render:** progress per step, elapsed and remaining time, readable log, cancel; then player, file path, warnings.
6. **Characters:** character sheet (angles × emotions) with approval state.
7. **Skills:** installed skills, version, health, example run.
8. **Settings:** default voice, folders, theme, optional Gemini key, **System check**.

### 11.5 Behaviour

- One primary button per screen, named by what it does: `Tạo giọng đọc`, `Duyệt hình`, `Xuất video`.
- Every screen defines empty, loading, error and success states. An error says what failed and how to fix it.
- Autosave. Editing an approved script marks later steps as outdated and lists what will be redone.
- Shortcuts: Space play, ←/→ frame, Shift+←/→ shot, Ctrl/Cmd+S save, Ctrl/Cmd+Enter next step.
- Preview loads the skill's scene in a sandboxed iframe at reduced resolution and calls `renderFrame(f)` synced to the audio. Before voice exists it uses estimated timing and says so.
- Designed for ≥ 1280 px; below that the preview moves to a drawer. Visible keyboard focus, labelled controls, WCAG AA contrast.

## 12. Errors to anticipate

| Stage | Failure | Prevention or handling |
|---|---|---|
| Setup | Missing FFmpeg, Chromium, model; no internet on first run | `pnpm studio:doctor` reports each with a fix command. Note: `pnpm doctor` is a built-in pnpm command, do not use that name |
| Setup | Interrupted or corrupt model download | Resume, verify checksum or load test |
| Setup | Low disk or RAM | Check before each job |
| Files | Spaces or Vietnamese characters in paths; long Windows paths | Test with such a path; use path APIs |
| Files | Duplicate or unsafe slug | ASCII slug (`đ`→`d`), add suffix, reject traversal |
| Files | Half-written JSON; file locked on Windows | Write temp then rename, retry rename |
| Input | Wrong encoding, NFD text, fenced output, unknown id | Section 9.3 |
| TTS | Mispronounced names or numbers | `[display\|spoken]` override |
| TTS | Truncated, repeated or silent audio | Checks and new take (10.1); manual listen |
| Align | Wrong or missing words | Sequence alignment, interpolate, flag |
| Render | No GPU in headless Chromium, very slow | Detect renderer at M0, record fps, adjust flags |
| Render | Missing glyphs, font not loaded | Bundled fonts, await load, diacritics test |
| Render | Memory growth, crash at frame N | Chunked render and resume |
| Render | Pixel differences across machines | Compare golden images with tolerance, same machine |
| Visual | Missing face, clipping, floating, camera inside wall | Section 7 tests and character sheet |
| Audio | Clipping, music over voice, drift | Loudness rules, ffprobe check |
| Jobs | App closed mid-job | On start, mark `running` as `interrupted`; resume from cache |
| Jobs | Double click or two tabs | Server-side lock per project, optimistic version on save |
| Server | Port in use | Try the next port and print the URL |
| Versions | Skill updated after a video was made | Compare `skillVersion`, warn, never rewrite silently |
| Gemini | 429, invalid JSON, model retired | Backoff, max 2 repairs, model name from env |

**Job states:** `draft → parsed → review_script → voicing → aligning → review_stills → rendering → done`, plus `failed`, `cancelled`, `interrupted`. Each failure stores step, message and hint.

**Security:** bind to localhost; check `Host` and `Origin` on **all** requests; confine file access to the project root; do not render raw HTML from markdown; block external network in the render browser; never log or return the API key.

## 13. Gemini mode (optional, M7)

```env
GEMINI_API_KEY=
GEMINI_MODEL_MAIN=gemini-3.8-flash
GEMINI_MODEL_FAST=gemini-3.5-flash-lite
```

Gemini returns the same project JSON, validated by the same rules, with at most 2 repair rounds. Cache responses. Free-tier quotas are per project and can be low; check AI Studio. Free-tier content may be used to improve Google's products, so send nothing private.

## 14. Milestones

| M | Work | Acceptance |
|---|---|---|
| M0 | Repo skeleton; `studio:doctor`; spike VieNeu, faster-whisper, WebGL capture, FFmpeg | All checks pass; TTS speed and render fps recorded; results written to `docs/progress.md` |
| M1 | Schemas, parser, `studio:validate`, guide export | Example `video.md` parses; a bad-input test set reports correct lines |
| M2 | TTS, alignment, timeline, mix | `video.md` produces `vo.wav` and `words.json`; editing one line re-synthesizes only that line |
| M3a | Character rig and character sheet | Owner approves faces at all angles and emotions |
| M3b | Playwright engine; `cartoon-3d` with 2 characters, 2 scenes, 3 cameras | 30 s MP4; section 7 passes; a frame rendered twice matches |
| M4 | End-to-end CLI with resume and cancel; guide tested with an external agent | With no API key: valid file within 2 correction rounds; killing the process and restarting completes the video |
| M5 | Web UI (section 11) | Full flow without a terminal; every screen has all four states; keyboard works; screenshots approved |
| M6 | `stickman` skill | Added **without changing core** |
| M7 | Optional Gemini mode | 5 ideas each give valid projects within 2 repairs |
| M8 | Remotion adapter + `motion-graphic` | Same project format produces MP4 |

First usable release: end of M5.

**Greenfield:** this is a new codebase. There is no old repository to audit or reuse.

## 15. Testing

- Unit: schemas, parser, slug, token mapping, word-to-frame.
- Integration: each skill's example renders 5 frames compared with golden images.
- Pipeline tests use fake TTS and LLM providers so they are fast and free.
- UI: one Playwright end-to-end test of the main flow.
- Video QA: no black frames, audio present, captions match script, A/V in sync.

## 16. Later

New skills via `skills/_template` and `pnpm studio:skill-test <id>`; 16:9; multi-voice conversations; batch render; thumbnails; more channels; other TTS or LLM providers. Schema changes bump `schemaVersion` and ship a migration.

## 17. Open questions for the owner

Ask these at the start of M0:

1. Machine: do not ask, it is in section 3. `studio:doctor` confirms it.
2. Audience, topics, main characters and usual video length of the channel?
3. Which voices for which characters?

## 18. Owner verification on Windows

The owner is the one who verifies on the real machine. A milestone is done only after the owner's run passes.

For every milestone N, deliver:

- `scripts/windows/mN-check.ps1`: installs what is missing from the project, runs the checks, writes one report to `docs/reports/mN.txt`. Works in Windows PowerShell 5.1, with UTF-8 output, from a path containing spaces. Continues after a failed check and ends with a PASS / FAIL / NOT RUN table. Never changes system settings.
- `docs/test-mN.vi.md`: in Vietnamese, numbered steps, exact command, expected result, and what to send back on failure.

| M | What the owner checks |
|---|---|
| M0 | `studio:doctor` (CPU, RAM, GPU, disk, tool versions); one spoken WAV and the preset voice list; word timestamps for that WAV; capture fps and whether WebGL uses the GPU; FFmpeg makes a playable MP4 |
| M1 | The example `video.md` passes; a broken one shows the right line numbers; guide export opens and reads well |
| M2 | Listen to `vo.wav`; names and numbers pronounced correctly; editing one line re-synthesizes only that line |
| M3a | Open the character sheet; approve every face |
| M3b | Play the 30 s video; check faces, sets, contact with objects, camera, captions; note render time |
| M4 | Run with no API key; close the window mid-render, run again, it resumes |
| M5 | Full flow in the browser with no terminal after start; Vietnamese typing, shortcuts, dark mode |
| M6 | A stickman video renders; `git diff` shows core unchanged |
| M7 | Idea to video with the owner's Gemini key |
| M8 | A chart video renders through Remotion |

After the owner's report: record measured numbers in `docs/progress.md`, fix failures, and ask for a re-run. Do not start the next milestone before approval.
