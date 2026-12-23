import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { loadChannels, loadSkills, parseVideoMarkdown } from "@meocam/parser";
import {
  acquireProjectLock,
  createProjectLogger,
  PipelineCancelledError,
  readJsonIfExists,
  runAudioPipeline,
  runJobPreflight,
  updateJobState,
  type AlignProvider,
  type JobPreflightResult,
  type TtsProvider,
} from "@meocam/pipeline";
import type { JobState, ValidationDiagnostic } from "@meocam/schema";
import { createRenderEngineForSkill } from "./engine-factory.ts";
import {
  RenderCancelledError,
  type ChannelPalette,
  type RenderEngine,
  type RenderProgress,
  type RenderProjectInput,
  type RenderStillsResult,
  type RenderVideoResult,
  type StillFrameRequest,
} from "./types.ts";

const FALLBACK_WIDTH = 1080;
const FALLBACK_HEIGHT = 1920;
const FALLBACK_FPS = 30;

/**
 * Deterministic synthetic audio provider for --fake-audio dry-runs and automated tests
 * when Python TTS/ASR workers are offline.
 */
export function createSyntheticAudioProviders(): {
  ttsProvider: TtsProvider;
  alignProvider: AlignProvider;
} {
  const ttsProvider: TtsProvider = {
    name: "fake-tts",
    modelVersion: "fake-sine-tts-v1",
    async listVoices() {
      return [{ id: "fake-voice", description: "Synthetic fake voice" }];
    },
    async synthesizeLine(req) {
      const words = req.text.trim().split(/\s+/).filter(Boolean);
      const durationSec = Number(Math.max(1.2, words.length * 0.34).toFixed(3));
      fs.mkdirSync(path.dirname(req.outputPath), { recursive: true });
      execFileSync(
        "ffmpeg",
        [
          "-y",
          "-hide_banner",
          "-loglevel",
          "error",
          "-f",
          "lavfi",
          "-i",
          `sine=frequency=320:sample_rate=48000:duration=${durationSec}`,
          "-af",
          "volume=0.18",
          "-ac",
          "1",
          "-ar",
          "48000",
          "-c:a",
          "pcm_s16le",
          req.outputPath,
        ],
        { stdio: ["ignore", "pipe", "pipe"] },
      );
      return {
        outputPath: req.outputPath,
        voice: req.voice ?? "fake-voice",
        elapsedSec: 0.05,
        metrics: {
          durationSec,
          sampleRate: 48000,
          channels: 1,
          sampleWidth: 2,
          rms: 0.12,
          peak: 0.2,
          isSilent: false,
          isClipped: false,
        },
      };
    },
    async dispose() {
      return undefined;
    },
  };

  const alignProvider: AlignProvider = {
    name: "fake-align",
    modelVersion: "fake-uniform-align-v1",
    async transcribeLine(req) {
      const rawTokens = (req.expectedSpokenText ?? "").trim().split(/\s+/).filter(Boolean);
      const probeRaw = execFileSync(
        "ffprobe",
        [
          "-v",
          "error",
          "-show_entries",
          "format=duration",
          "-of",
          "default=noprint_wrappers=1:nokey=1",
          req.audioPath,
        ],
        { encoding: "utf8" },
      ).trim();
      const dur = Math.max(0.5, Number(probeRaw) || 1.5);
      const step = dur / Math.max(1, rawTokens.length);
      return {
        audioPath: req.audioPath,
        language: "vi",
        durationSec: dur,
        elapsedSec: 0.02,
        words: rawTokens.map((word, idx) => ({
          word,
          start: Number((idx * step).toFixed(4)),
          end: Number(((idx + 1) * step).toFixed(4)),
          probability: 0.99,
        })),
      };
    },
    async dispose() {
      return undefined;
    },
  };

  return { ttsProvider, alignProvider };
}

export interface RunProjectBuildOptions {
  workspaceRoot: string;
  sourceMarkdownPath: string;
  projectDir?: string | undefined;
  voiceOverride?: string | undefined;
  refAudioOverride?: string | undefined;
  regenerateLines?: readonly string[] | undefined;
  musicPath?: string | undefined;
  chunkSize?: number | undefined;
  resume?: boolean | undefined;
  stillsOnly?: boolean | undefined;
  skipStills?: boolean | undefined;
  crf?: number | undefined;
  commandName?: string | undefined;
  ttsProvider?: TtsProvider | undefined;
  alignProvider?: AlignProvider | undefined;
  renderEngine?: RenderEngine | undefined;
  signal?: AbortSignal | undefined;
  onLog?: ((message: string) => void) | undefined;
  onProgress?: ((progress: RenderProgress) => void) | undefined;
  onChunkComplete?: ((chunkIndex: number, totalChunks: number) => void) | undefined;
}

export interface RunProjectBuildResult {
  ok: boolean;
  cancelled: boolean;
  resumed: boolean;
  previousJobState: JobState | null;
  recoveredFromInterrupted: boolean;
  staleLockCleared: boolean;
  projectDir: string;
  slug: string;
  logFilePath: string;
  warnings: ValidationDiagnostic[];
  preflight: JobPreflightResult;
  audio: {
    totalDurationSec: number;
    totalFrames: number;
    synthesizedLines: number;
    cachedLines: number;
    alignedLines: number;
    cachedAlignments: number;
    lowConfidenceLines: number;
  } | null;
  stills: {
    ok: boolean;
    count: number;
    dir: string;
    reused: boolean;
  } | null;
  render: RenderVideoResult | null;
}

/**
 * Unified end-to-end M4 project production pipeline (PLAN.md Sections 8, 10, 12, 14):
 * - Runs completely offline with NO API key required.
 * - Acquires an exclusive PID project lock and automatically recovers stale 'interrupted' jobs.
 * - Writes crash-safe timestamped logs to `projects/<slug>/logs/`.
 * - Runs disk, RAM, and skillVersion preflight checks without silently rewriting skillVersion.
 * - Executes cached TTS/ASR/mix -> optional shot stills -> chunked resumable render + QA.
 * - Handles graceful AbortSignal cancellation (saves 'cancelled', preserves caches & chunks).
 */
export async function runProjectBuild(
  opts: RunProjectBuildOptions,
): Promise<RunProjectBuildResult> {
  const resume = opts.resume ?? true;
  const chunkSize = opts.chunkSize ?? 300;
  const commandName = opts.commandName ?? "studio:build";

  if (!fs.existsSync(opts.sourceMarkdownPath)) {
    throw new Error(`Source markdown file not found: ${opts.sourceMarkdownPath}`);
  }

  const rawMd = fs.readFileSync(opts.sourceMarkdownPath, "utf8");
  const skills = loadSkills(path.join(opts.workspaceRoot, "skills"));
  const channels = loadChannels(path.join(opts.workspaceRoot, "channels"));
  const parsed = parseVideoMarkdown(rawMd, { skills, channels });

  if (!parsed.ok || !parsed.bundle) {
    const details = parsed.errors
      .map((e) => `Line ${e.line} [${e.code}]: ${e.message}`)
      .join("\n");
    throw new Error(`Invalid video.md (${parsed.errors.length} error(s)):\n${details}`);
  }

  const bundle = parsed.bundle;
  const projectDir =
    opts.projectDir ?? path.join(opts.workspaceRoot, "projects", bundle.project.slug);

  const lock = acquireProjectLock(projectDir, commandName);
  const logger = createProjectLogger(projectDir, {
    prefix: "build",
    onLog: opts.onLog,
  });
  const log = logger.log;

  const resumed =
    resume &&
    (lock.recoveredFromInterrupted ||
      lock.previousState === "interrupted" ||
      lock.previousState === "cancelled" ||
      lock.previousState === "failed" ||
      lock.previousState === "review_stills");

  let audioSummary: RunProjectBuildResult["audio"] = null;
  let stillsSummary: RunProjectBuildResult["stills"] = null;
  let renderResult: RenderVideoResult | null = null;
  let preflight: JobPreflightResult = {
    ok: true,
    freeDiskMb: null,
    freeRamMb: 0,
    warnings: [],
    errors: [],
  };

  try {
    log(
      `[build] starting slug=${bundle.project.slug} skill=${bundle.project.skillId}@${bundle.project.skillVersion} channel=${bundle.project.channelId} resume=${resume} chunkSize=${chunkSize}`,
    );
    if (lock.staleLockCleared) {
      log(`[build] cleared stale lock from previous terminated process`);
    }
    if (lock.recoveredFromInterrupted) {
      log(`[build] detected crashed prior run -> marked interrupted and resuming from cache`);
    } else if (resumed && lock.previousState) {
      log(`[build] resuming from previous job state '${lock.previousState}'`);
    }

    preflight = runJobPreflight({
      projectDir,
      bundle,
      installedSkills: skills,
    });
    for (const w of preflight.warnings) {
      log(`[preflight][warn] ${w}`);
    }
    if (!preflight.ok) {
      const msg = preflight.errors.join("; ");
      updateJobState(projectDir, "failed", {
        step: "preflight",
        message: msg,
        hint: "Free up disk space on the target drive and retry.",
      });
      throw new Error(`Preflight failed: ${msg}`);
    }

    if (opts.signal?.aborted) {
      throw new PipelineCancelledError();
    }

    // --- Stage 1: Audio, Alignment, Timeline & Mix ---
    log(`[1/3] Running audio, alignment & mix pipeline...`);
    const audioResult = await runAudioPipeline({
      workspaceRoot: opts.workspaceRoot,
      sourceMarkdownPath: opts.sourceMarkdownPath,
      projectDir,
      voiceOverride: opts.voiceOverride,
      refAudioOverride: opts.refAudioOverride,
      regenerateLines: opts.regenerateLines,
      musicPath: opts.musicPath,
      ttsProvider: opts.ttsProvider,
      alignProvider: opts.alignProvider,
      signal: opts.signal,
      onLog: log,
    });

    audioSummary = {
      totalDurationSec: audioResult.wordsJson.totalDurationSec,
      totalFrames: audioResult.wordsJson.totalFrames,
      synthesizedLines: audioResult.synthesizedLines.length,
      cachedLines: audioResult.cachedLines.length,
      alignedLines: audioResult.alignedLines.length,
      cachedAlignments: audioResult.cachedAlignments.length,
      lowConfidenceLines: audioResult.lowConfidenceLines.length,
    };

    const palettePath = path.join(
      opts.workspaceRoot,
      "channels",
      bundle.project.channelId,
      "palette.json",
    );
    const palette = readJsonIfExists<ChannelPalette>(palettePath) ?? undefined;

    const renderInput: RenderProjectInput = {
      workspaceRoot: opts.workspaceRoot,
      projectDir: audioResult.projectDir,
      skillId: bundle.project.skillId,
      channelId: bundle.project.channelId,
      width: bundle.project.size.width ?? FALLBACK_WIDTH,
      height: bundle.project.size.height ?? FALLBACK_HEIGHT,
      fps: bundle.project.fps ?? FALLBACK_FPS,
      wordsJson: audioResult.wordsJson,
      mixWavPath: audioResult.mixWavPath,
      palette,
    };

    const loadedSkill = skills[bundle.project.skillId];
    const skillEngine = loadedSkill?.enabled ? loadedSkill.manifest.engine : "playwright";
    const engine = opts.renderEngine ?? createRenderEngineForSkill(skillEngine);
    log(`[build] selected render engine: ${engine.name} (skill=${bundle.project.skillId})`);

    // --- Stage 2: Representative Shot Stills ---
    if (!opts.skipStills) {
      const stillsDir = path.join(audioResult.projectDir, "stills");
      const stillRequests: StillFrameRequest[] = audioResult.wordsJson.shots.map((shot) => {
        const midFrame = Math.min(
          Math.max(0, audioResult.wordsJson.totalFrames - 1),
          Math.floor((shot.startFrame + shot.endFrame) / 2),
        );
        return {
          frame: midFrame,
          shotId: shot.id,
          fileName: `shot-${shot.id}.png`,
        };
      });

      const canReuseStills =
        resume &&
        !opts.stillsOnly &&
        audioSummary.synthesizedLines === 0 &&
        stillRequests.every((req) => fs.existsSync(path.join(stillsDir, req.fileName)));

      if (canReuseStills) {
        log(`[2/3] Reusing ${stillRequests.length} existing shot stills in ${stillsDir}`);
        stillsSummary = {
          ok: true,
          count: stillRequests.length,
          dir: stillsDir,
          reused: true,
        };
      } else {
        log(`[2/3] Capturing ${stillRequests.length} shot stills...`);
        const stillsRes: RenderStillsResult = await engine.stills(renderInput, stillRequests, {
          signal: opts.signal,
          onLog: log,
        });
        stillsSummary = {
          ok: stillsRes.ok,
          count: stillsRes.stills.length,
          dir: stillsRes.stillsDir,
          reused: false,
        };
      }
    }

    if (opts.stillsOnly) {
      log(`[build] stills-only run complete (ok=${Boolean(stillsSummary?.ok)})`);
      return {
        ok: Boolean(stillsSummary?.ok),
        cancelled: false,
        resumed,
        previousJobState: lock.previousState,
        recoveredFromInterrupted: lock.recoveredFromInterrupted,
        staleLockCleared: lock.staleLockCleared,
        projectDir: audioResult.projectDir,
        slug: audioResult.slug,
        logFilePath: logger.logFilePath,
        warnings: parsed.warnings,
        preflight,
        audio: audioSummary,
        stills: stillsSummary,
        render: null,
      };
    }

    // --- Stage 3: Chunked Resumable Render, Encode & QA ---
    log(
      `[3/3] Rendering ${renderInput.wordsJson.totalFrames} frames (${renderInput.wordsJson.totalDurationSec}s @ ${renderInput.fps} fps, chunkSize=${chunkSize}, resume=${resume})...`,
    );
    renderResult = await engine.render(renderInput, {
      chunkSize,
      resume,
      crf: opts.crf,
      signal: opts.signal,
      onLog: log,
      onProgress: opts.onProgress,
      onChunkComplete: opts.onChunkComplete,
    });

    const ok = renderResult.ok && (stillsSummary ? stillsSummary.ok : true);
    log(
      `[build] finished ok=${ok} out=${renderResult.outMp4Path} chunksRendered=${renderResult.chunksRendered} chunksReused=${renderResult.chunksReused}`,
    );

    return {
      ok,
      cancelled: false,
      resumed,
      previousJobState: lock.previousState,
      recoveredFromInterrupted: lock.recoveredFromInterrupted,
      staleLockCleared: lock.staleLockCleared,
      projectDir: audioResult.projectDir,
      slug: audioResult.slug,
      logFilePath: logger.logFilePath,
      warnings: parsed.warnings,
      preflight,
      audio: audioSummary,
      stills: stillsSummary,
      render: renderResult,
    };
  } catch (err) {
    if (err instanceof PipelineCancelledError || err instanceof RenderCancelledError) {
      updateJobState(projectDir, "cancelled", null);
      log(`[build] cancelled cleanly; completed audio cache and render chunks preserved for resume.`);
      return {
        ok: false,
        cancelled: true,
        resumed,
        previousJobState: lock.previousState,
        recoveredFromInterrupted: lock.recoveredFromInterrupted,
        staleLockCleared: lock.staleLockCleared,
        projectDir,
        slug: bundle.project.slug,
        logFilePath: logger.logFilePath,
        warnings: parsed.warnings,
        preflight,
        audio: audioSummary,
        stills: stillsSummary,
        render: renderResult,
      };
    }
    const msg = err instanceof Error ? err.message : String(err);
    log(`[build][error] ${msg}`);
    throw err;
  } finally {
    lock.release();
  }
}
