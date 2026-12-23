import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildFfmpegEncodeArgs,
  buildSyntheticSpikeArgs,
  validateFfprobeOutput,
  type FfprobeOutput,
} from "../lib/media-spike.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workspaceRoot = path.resolve(__dirname, "..", "..");

function getArg(flag: string, fallback = ""): string {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1] ?? fallback;
  }
  return fallback;
}

const framesDirArg = getArg("--frames-dir");
const audioArg = getArg("--audio");
// Default output directory intentionally tests spaces + Vietnamese characters (Section 12)
const outPath = path.resolve(
  workspaceRoot,
  getArg("--out", path.join(".tmp", "m0-spike", "thư mục kiểm tra", "out-spike.mp4")),
);

const fps = 30;
const width = 1080;
const height = 1920;

fs.mkdirSync(path.dirname(outPath), { recursive: true });
const tempOutPath = path.join(path.dirname(outPath), `.tmp-${path.basename(outPath)}`);

const hasFrames =
  Boolean(framesDirArg) &&
  fs.existsSync(path.join(path.resolve(workspaceRoot, framesDirArg), "frame-000001.png"));
const hasAudio = Boolean(audioArg) && fs.existsSync(path.resolve(workspaceRoot, audioArg));

let mode: "captured-frames-and-audio" | "synthetic-testsrc" = "synthetic-testsrc";
let expectedDurationSec = 2;

const t0 = performance.now();

if (hasFrames && hasAudio) {
  mode = "captured-frames-and-audio";
  const resolvedFramesDir = path.resolve(workspaceRoot, framesDirArg);
  const resolvedAudio = path.resolve(workspaceRoot, audioArg);
  const pngFiles = fs.readdirSync(resolvedFramesDir).filter((f) => /^frame-\d{6}\.png$/.test(f));
  const framesDurationSec = Math.max(1, pngFiles.length / fps);

  const audioProbeRaw = execFileSync(
    "ffprobe",
    ["-v", "quiet", "-print_format", "json", "-show_format", resolvedAudio],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
  );
  const audioProbe = JSON.parse(audioProbeRaw) as FfprobeOutput;
  const parsedAudioDuration = audioProbe.format?.duration ? Number.parseFloat(audioProbe.format.duration) : NaN;
  expectedDurationSec = Number.isFinite(parsedAudioDuration) && parsedAudioDuration > 0.3
    ? parsedAudioDuration
    : framesDurationSec;

  const args = buildFfmpegEncodeArgs({
    framePattern: path.join(resolvedFramesDir, "frame-%06d.png"),
    audioPath: resolvedAudio,
    outputPath: tempOutPath,
    fps,
    durationSec: expectedDurationSec,
    loopFrames: expectedDurationSec > framesDurationSec,
  });
  execFileSync("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
} else {
  const args = buildSyntheticSpikeArgs({
    outputPath: tempOutPath,
    width,
    height,
    fps,
    durationSec: expectedDurationSec,
  });
  execFileSync("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
}

// Atomic rename per Section 10.4
if (fs.existsSync(outPath)) {
  fs.unlinkSync(outPath);
}
fs.renameSync(tempOutPath, outPath);

const encodeElapsedSec = Number(((performance.now() - t0) / 1000).toFixed(3));

const probeRaw = execFileSync(
  "ffprobe",
  ["-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", outPath],
  { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
);
const probeJson = JSON.parse(probeRaw) as FfprobeOutput;

const qa = validateFfprobeOutput(probeJson, {
  width,
  height,
  fps,
  minFrames: Math.floor(expectedDurationSec * fps) - 1,
  maxAvDriftSec: Number((1 / fps + 0.02).toFixed(4)),
});

const summary = {
  ok: qa.ok,
  mode,
  outputMp4: outPath,
  fileSizeBytes: fs.statSync(outPath).size,
  encodeElapsedSec,
  qa,
};

process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
if (!qa.ok) {
  process.exitCode = 2;
}
