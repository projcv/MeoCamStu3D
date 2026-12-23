import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createSyntheticAudioProviders,
  runProjectBuild,
} from "@meocam/render";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workspaceRoot = path.resolve(__dirname, "..");

interface BuildCliArgs {
  sourcePath: string;
  projectDir?: string | undefined;
  voice?: string | undefined;
  refAudio?: string | undefined;
  musicPath?: string | undefined;
  regenerateLines?: string[] | undefined;
  chunkSize: number;
  resume: boolean;
  stillsOnly: boolean;
  skipStills: boolean;
  fakeAudio: boolean;
  json: boolean;
}

function parseArgs(argv: string[]): BuildCliArgs {
  let sourcePath = "";
  let projectDir: string | undefined;
  let voice: string | undefined;
  let refAudio: string | undefined;
  let musicPath: string | undefined;
  let regenerateLines: string[] | undefined;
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
    } else if (arg === "--music" && argv[i + 1]) {
      musicPath = path.resolve(argv[++i]!);
    } else if (arg === "--regenerate" && argv[i + 1]) {
      regenerateLines = argv[++i]!
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (arg === "--chunk-size" && argv[i + 1]) {
      chunkSize = Math.max(1, Number(argv[++i]!));
    } else if (arg === "--resume") {
      resume = true;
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
    process.stderr.write(
      "Usage: pnpm studio:build <video.md> [--project-dir <dir>] [--voice <id>] [--ref-audio <wav>] [--music <wav>] [--regenerate l1,l3] [--chunk-size 300] [--resume|--no-resume] [--stills-only] [--skip-stills] [--fake-audio] [--json]\n",
    );
    process.exit(1);
  }

  return {
    sourcePath,
    projectDir,
    voice,
    refAudio,
    musicPath,
    regenerateLines,
    chunkSize,
    resume,
    stillsOnly,
    skipStills,
    fakeAudio,
    json,
  };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const abortController = new AbortController();
  let receivedSignal: NodeJS.Signals | null = null;

  const handleSignal = (sig: NodeJS.Signals) => {
    if (abortController.signal.aborted) {
      process.stderr.write(`\nReceived second ${sig}; forcing immediate exit.\n`);
      process.exit(sig === "SIGINT" ? 130 : 143);
    }
    receivedSignal = sig;
    if (!args.json) {
      process.stderr.write(
        `\nReceived ${sig} — cancelling gracefully and saving completed caches/chunks...\n`,
      );
    }
    abortController.abort();
  };

  process.on("SIGINT", handleSignal);
  process.on("SIGTERM", handleSignal);

  const fake = args.fakeAudio ? createSyntheticAudioProviders() : null;

  try {
    const result = await runProjectBuild({
      workspaceRoot,
      sourceMarkdownPath: args.sourcePath,
      projectDir: args.projectDir,
      voiceOverride: args.voice,
      refAudioOverride: args.refAudio,
      musicPath: args.musicPath,
      regenerateLines: args.regenerateLines,
      chunkSize: args.chunkSize,
      resume: args.resume,
      stillsOnly: args.stillsOnly,
      skipStills: args.skipStills,
      commandName: "studio:build",
      ttsProvider: fake?.ttsProvider,
      alignProvider: fake?.alignProvider,
      signal: abortController.signal,
      onLog: (msg) => {
        if (!args.json) {
          console.log(msg);
        }
      },
      onProgress: (p) => {
        if (!args.json && p.phase === "frames") {
          console.log(
            `  progress: ${p.completedFrames}/${p.totalFrames} frames (chunk ${p.chunkIndex + 1}/${p.totalChunks}${p.fpsEstimate ? `, ~${p.fpsEstimate} fps` : ""})`,
          );
        }
      },
    });

    if (args.json) {
      console.log(JSON.stringify(result, null, 2));
    } else if (result.cancelled) {
      console.log("");
      console.log(`Build cancelled cleanly. Re-run the same command to resume from cache.`);
      console.log(`Log: ${result.logFilePath}`);
    } else if (result.render) {
      const r = result.render;
      console.log("");
      console.log(`Build complete : ${r.outMp4Path}`);
      console.log(
        `Resume stats   : resumed=${result.resumed} | audio cached=${result.audio?.cachedLines ?? 0}, synth=${result.audio?.synthesizedLines ?? 0} | chunks reused=${r.chunksReused}/${r.totalChunks}, rendered=${r.chunksRendered}`,
      );
      console.log(
        `Resolution     : ${r.videoQa.width}x${r.videoQa.height} @ ${r.videoQa.fps} fps | Video: ${r.videoQa.videoDurationSec}s | Audio: ${r.videoQa.audioDurationSec}s | Drift: ${r.videoQa.avDriftSec}s`,
      );
      console.log(
        `GPU            : ${r.usesHardwareGpu ? "HARDWARE" : "SOFTWARE"} (${r.glRenderer}) | Capture: ${r.captureFps} fps | Total: ${r.totalElapsedSec}s`,
      );
      console.log(
        `QA             : Determinism=${r.deterministicCheck.match ? "PASS" : "FAIL"} | Section7=${r.section7Qa.ok ? "PASS" : "FAIL"} | VideoQA=${r.videoQa.ok ? "PASS" : "FAIL"}`,
      );
      console.log(`Log            : ${result.logFilePath}`);
    } else if (result.stills) {
      console.log(`Stills complete: ${result.stills.count} files in ${result.stills.dir}`);
      console.log(`Log            : ${result.logFilePath}`);
    }

    if (result.cancelled) {
      process.exit(receivedSignal === "SIGTERM" ? 143 : 130);
    }
    if (!result.ok) {
      process.exit(1);
    }
  } finally {
    process.off("SIGINT", handleSignal);
    process.off("SIGTERM", handleSignal);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
