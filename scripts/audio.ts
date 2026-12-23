import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  FakeAlignProvider,
  FakeTtsProvider,
  runAudioPipeline,
} from "@meocam/pipeline";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workspaceRoot = path.resolve(__dirname, "..");

function printUsage(): void {
  process.stderr.write(
    "Usage: pnpm studio:audio <path/to/video.md> [--project-dir <dir>] [--voice <id>] [--ref-audio <wav>] [--regenerate <l1,l2>] [--pause <sec>] [--music <wav>] [--fake] [--json]\n",
  );
}

const args = process.argv.slice(2);
let sourceArg: string | undefined;
let projectDirArg: string | undefined;
let voiceArg: string | undefined;
let refAudioArg: string | undefined;
let musicArg: string | undefined;
let pauseArg: number | undefined;
const regenerateLines: string[] = [];
let fakeMode = false;
let jsonMode = false;

for (let i = 0; i < args.length; i += 1) {
  const arg = args[i]!;
  if (arg === "--help" || arg === "-h") {
    printUsage();
    process.exit(0);
  } else if (arg === "--fake") {
    fakeMode = true;
  } else if (arg === "--json") {
    jsonMode = true;
  } else if (arg === "--project-dir" && args[i + 1]) {
    projectDirArg = args[++i];
  } else if (arg === "--voice" && args[i + 1]) {
    voiceArg = args[++i];
  } else if (arg === "--ref-audio" && args[i + 1]) {
    refAudioArg = args[++i];
  } else if (arg === "--music" && args[i + 1]) {
    musicArg = args[++i];
  } else if (arg === "--pause" && args[i + 1]) {
    const val = Number(args[++i]);
    if (!Number.isFinite(val) || val < 0 || val > 2) {
      process.stderr.write(`Invalid --pause value: ${args[i]}\n`);
      process.exit(1);
    }
    pauseArg = val;
  } else if (arg === "--regenerate" && args[i + 1]) {
    const raw = args[++i]!;
    for (const part of raw.split(",")) {
      const trimmed = part.trim();
      if (trimmed) regenerateLines.push(trimmed);
    }
  } else if (!arg.startsWith("--") && !sourceArg) {
    sourceArg = arg;
  } else {
    process.stderr.write(`Unknown or incomplete argument: ${arg}\n`);
    printUsage();
    process.exit(1);
  }
}

if (!sourceArg) {
  printUsage();
  process.exit(1);
}

const resolvedSource = path.resolve(process.cwd(), sourceArg);
if (!fs.existsSync(resolvedSource)) {
  process.stderr.write(`File not found: ${resolvedSource}\n`);
  process.exit(1);
}

const resolvedProjectDir = projectDirArg
  ? path.resolve(process.cwd(), projectDirArg)
  : undefined;
const resolvedRefAudio = refAudioArg
  ? path.resolve(process.cwd(), refAudioArg)
  : undefined;
const resolvedMusic = musicArg
  ? path.resolve(process.cwd(), musicArg)
  : undefined;

const result = await runAudioPipeline({
  workspaceRoot,
  sourceMarkdownPath: resolvedSource,
  projectDir: resolvedProjectDir,
  voiceOverride: voiceArg,
  refAudioOverride: resolvedRefAudio,
  regenerateLines,
  pauseSec: pauseArg,
  musicPath: resolvedMusic,
  ...(fakeMode
    ? {
        ttsProvider: new FakeTtsProvider(),
        alignProvider: new FakeAlignProvider(),
      }
    : {}),
  onLog: (msg) => {
    const stream = jsonMode ? process.stderr : process.stdout;
    stream.write(`${msg}\n`);
  },
});

if (jsonMode) {
  const summary = {
    slug: result.slug,
    projectDir: result.projectDir,
    synthesizedLines: result.synthesizedLines,
    cachedLines: result.cachedLines,
    alignedLines: result.alignedLines,
    cachedAlignments: result.cachedAlignments,
    lowConfidenceLines: result.lowConfidenceLines,
    voWavPath: result.voWavPath,
    mixWavPath: result.mixWavPath,
    wordsJsonPath: result.wordsJsonPath,
    voProbe: result.voProbe,
    mixProbe: result.mixProbe,
    totalDurationSec: result.wordsJson.totalDurationSec,
    totalFrames: result.wordsJson.totalFrames,
    wordCount: result.wordsJson.words.length,
    shotCount: result.wordsJson.shots.length,
  };
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
} else {
  process.stdout.write("\n--- M2 Audio Pipeline Summary ---\n");
  process.stdout.write(`Project       : ${result.projectDir}\n`);
  process.stdout.write(
    `TTS lines     : synthesized=[${result.synthesizedLines.join(", ")}] | cached=[${result.cachedLines.join(", ")}]\n`,
  );
  process.stdout.write(
    `Align lines   : aligned=[${result.alignedLines.join(", ")}] | cached=[${result.cachedAlignments.join(", ")}]\n`,
  );
  process.stdout.write(
    `Low confidence: ${result.lowConfidenceLines.length > 0 ? result.lowConfidenceLines.join(", ") : "none"}\n`,
  );
  process.stdout.write(
    `vo.wav        : ${result.voWavPath} (${result.voProbe.durationSec}s, ${result.voProbe.sampleRate} Hz)\n`,
  );
  process.stdout.write(
    `mix.wav       : ${result.mixWavPath} (${result.mixProbe.durationSec}s, ${result.mixProbe.sampleRate} Hz)\n`,
  );
  process.stdout.write(
    `words.json    : ${result.wordsJsonPath} (${result.wordsJson.words.length} words, ${result.wordsJson.shots.length} shots, ${result.wordsJson.totalFrames} frames)\n`,
  );
}
