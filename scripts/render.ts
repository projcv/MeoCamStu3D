import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadChannels, loadSkills, parseVideoMarkdown } from "@meocam/parser";
import {
  readJsonIfExists,
  runAudioPipeline,
  type AlignProvider,
  type TtsProvider,
} from "@meocam/pipeline";
import {
  createRenderEngineForSkill,
  DEFAULT_VIDEO_FPS,
  DEFAULT_VIDEO_HEIGHT,
  DEFAULT_VIDEO_WIDTH,
  type ChannelPalette,
  type RenderProjectInput,
  type StillFrameRequest,
} from "@meocam/render";
import { execFileSync } from "node:child_process";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workspaceRoot = path.resolve(__dirname, "..");

interface CliArgs {
  sourcePath: string;
  projectDir?: string | undefined;
  voice?: string | undefined;
  refAudio?: string | undefined;
  chunkSize: number;
  resume: boolean;
  stillsOnly: boolean;
  skipStills: boolean;
  fakeAudio: boolean;
  json: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  let sourcePath = "";
  let projectDir: string | undefined;
  let voice: string | undefined;
  let refAudio: string | undefined;
  let chunkSize = 300;
  let resume = true;
  let stillsOnly = false;
  let skipStills = false;
  let fakeAudio = false;
  let json = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "--project-dir" && argv[i + 1]) {
      projectDir = path.resolve(argv[++i]!);
    } else if (arg === "--voice" && argv[i + 1]) {
      voice = argv[++i]!;
    } else if (arg === "--ref-audio" && argv[i + 1]) {
      refAudio = path.resolve(argv[++i]!);
    } else if (arg === "--chunk-size" && argv[i + 1]) {
      chunkSize = Math.max(1, Number(argv[++i]!));
    } else if (arg === "--no-resume") {
      resume = false;
    } else if (arg === "--stills-only") {
      stillsOnly = true;
    } else if (arg === "--skip-stills") {
      skipStills = true;
    } else if (arg === "--fake-audio") {
      fakeAudio = true;
    } else if (arg === "--json") {
      json = true;
    } else if (!arg.startsWith("-") && !sourcePath) {
      sourcePath = path.resolve(arg);
    }
  }

  if (!sourcePath) {
    console.error(
      "Usage: pnpm studio:render <video.md> [--project-dir <dir>] [--voice <id>] [--ref-audio <wav>] [--chunk-size 300] [--no-resume] [--stills-only] [--skip-stills] [--fake-audio] [--json]",
    );
    process.exit(1);
  }

  return {
    sourcePath,
    projectDir,
    voice,
    refAudio,
    chunkSize,
    resume,
    stillsOnly,
    skipStills,
    fakeAudio,
    json,
  };
}

/**
 * Deterministic synthetic audio provider for --fake-audio dry-runs when Python workers are offline.
 */
function createFakeProviders(): { ttsProvider: TtsProvider; alignProvider: AlignProvider } {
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
        ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", req.audioPath],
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

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const log = (msg: string) => {
    if (!args.json) {
      console.log(msg);
    }
  };

  // Validate source markdown first to read project metadata cleanly
  const rawMd = fs.readFileSync(args.sourcePath, "utf8");
  const skills = loadSkills(path.join(workspaceRoot, "skills"));
  const channels = loadChannels(path.join(workspaceRoot, "channels"));
  const parsed = parseVideoMarkdown(rawMd, { skills, channels });
  if (!parsed.ok || !parsed.bundle) {
    const details = parsed.errors.map((e) => `Line ${e.line} [${e.code}]: ${e.message}`).join("\n");
    throw new Error(`Invalid video.md:\n${details}`);
  }

  const fake = args.fakeAudio ? createFakeProviders() : null;

  log(`[1/3] Running audio, alignment & mix pipeline...`);
  const audioResult = await runAudioPipeline({
    workspaceRoot,
    sourceMarkdownPath: args.sourcePath,
    projectDir: args.projectDir,
    voiceOverride: args.voice,
    refAudioOverride: args.refAudio,
    ttsProvider: fake?.ttsProvider,
    alignProvider: fake?.alignProvider,
    onLog: log,
  });

  const palettePath = path.join(
    workspaceRoot,
    "channels",
    parsed.bundle.project.channelId,
    "palette.json",
  );
  const palette = readJsonIfExists<ChannelPalette>(palettePath) ?? undefined;

  const renderInput: RenderProjectInput = {
    workspaceRoot,
    projectDir: audioResult.projectDir,
    skillId: parsed.bundle.project.skillId,
    channelId: parsed.bundle.project.channelId,
    width: parsed.bundle.project.size.width ?? DEFAULT_VIDEO_WIDTH,
    height: parsed.bundle.project.size.height ?? DEFAULT_VIDEO_HEIGHT,
    fps: parsed.bundle.project.fps ?? DEFAULT_VIDEO_FPS,
    wordsJson: audioResult.wordsJson,
    mixWavPath: audioResult.mixWavPath,
    palette,
  };

  const loadedSkill = skills[parsed.bundle.project.skillId];
  const skillEngine = loadedSkill?.enabled ? loadedSkill.manifest.engine : "playwright";
  const engine = createRenderEngineForSkill(skillEngine);
  log(`[render] engine=${engine.name} skill=${parsed.bundle.project.skillId}`);

  // Build 1 representative still per shot (midpoint frame of each shot)
  let stillsResult = null;
  if (!args.skipStills) {
    log(`[2/3] Capturing ${audioResult.wordsJson.shots.length} shot stills...`);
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
    stillsResult = await engine.stills(renderInput, stillRequests, { onLog: log });
  }

  if (args.stillsOnly) {
    const out = {
      ok: Boolean(stillsResult?.ok),
      projectDir: audioResult.projectDir,
      stills: stillsResult,
    };
    if (args.json) {
      console.log(JSON.stringify(out, null, 2));
    } else {
      console.log(`Stills generated: ${stillsResult?.stills.length ?? 0} in ${stillsResult?.stillsDir}`);
    }
    if (!out.ok) process.exit(1);
    return;
  }

  log(
    `[3/3] Rendering ${renderInput.wordsJson.totalFrames} frames (${renderInput.wordsJson.totalDurationSec}s @ ${renderInput.fps} fps, chunkSize=${args.chunkSize})...`,
  );
  const renderResult = await engine.render(renderInput, {
    chunkSize: args.chunkSize,
    resume: args.resume,
    onLog: log,
    onProgress: (p) => {
      if (!args.json && p.phase === "frames") {
        log(
          `  progress: ${p.completedFrames}/${p.totalFrames} frames (chunk ${p.chunkIndex + 1}/${p.totalChunks}${p.fpsEstimate ? `, ~${p.fpsEstimate} fps` : ""})`,
        );
      }
    },
  });

  const payload = {
    ok: renderResult.ok && (stillsResult ? stillsResult.ok : true),
    projectDir: audioResult.projectDir,
    slug: audioResult.slug,
    audio: {
      totalDurationSec: audioResult.wordsJson.totalDurationSec,
      totalFrames: audioResult.wordsJson.totalFrames,
      synthesizedLines: audioResult.synthesizedLines.length,
      cachedLines: audioResult.cachedLines.length,
      lowConfidenceLines: audioResult.lowConfidenceLines.length,
    },
    stills: stillsResult
      ? {
          ok: stillsResult.ok,
          count: stillsResult.stills.length,
          dir: stillsResult.stillsDir,
        }
      : null,
    render: renderResult,
  };

  if (args.json) {
    console.log(JSON.stringify(payload, null, 2));
  } else {
    console.log("");
    console.log(`Render complete: ${renderResult.outMp4Path}`);
    console.log(
      `Resolution: ${renderResult.videoQa.width}x${renderResult.videoQa.height} @ ${renderResult.videoQa.fps} fps | Video: ${renderResult.videoQa.videoDurationSec}s | Audio: ${renderResult.videoQa.audioDurationSec}s | Drift: ${renderResult.videoQa.avDriftSec}s`,
    );
    console.log(
      `GPU: ${renderResult.usesHardwareGpu ? "HARDWARE" : "SOFTWARE"} (${renderResult.glRenderer}) | Capture: ${renderResult.captureFps} fps (${renderResult.captureElapsedSec}s) | Encode: ${renderResult.encodeElapsedSec}s | Total: ${renderResult.totalElapsedSec}s`,
    );
    console.log(
      `Determinism: ${renderResult.deterministicCheck.match ? "PASS" : "FAIL"} | Section 7 QA: ${renderResult.section7Qa.ok ? "PASS" : "FAIL"} | Video QA: ${renderResult.videoQa.ok ? "PASS" : "FAIL"}`,
    );
  }

  if (!payload.ok) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
