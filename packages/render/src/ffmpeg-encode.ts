import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { renameWithRetry } from "@meocam/pipeline";
import type { VideoQaReport } from "./types.ts";

export interface ChunkRange {
  index: number;
  startFrame: number;
  endFrame: number; // exclusive
}

/**
 * Splits [0, totalFrames) into deterministic chunks of `chunkSize` frames (default 300).
 */
export function computeChunkRanges(totalFrames: number, chunkSize = 300): ChunkRange[] {
  const safeTotal = Math.max(1, Math.floor(totalFrames));
  const safeChunk = Math.max(1, Math.floor(chunkSize));
  const ranges: ChunkRange[] = [];
  let idx = 0;
  for (let start = 0; start < safeTotal; start += safeChunk) {
    ranges.push({
      index: idx,
      startFrame: start,
      endFrame: Math.min(safeTotal, start + safeChunk),
    });
    idx += 1;
  }
  return ranges;
}

export function frameFileName(frameIndex: number): string {
  return `frame_${String(frameIndex).padStart(6, "0")}.png`;
}

export interface EncodeFramesOptions {
  framesDir: string;
  audioPath: string;
  fps: number;
  width: number;
  height: number;
  outMp4Path: string;
  crf?: number | undefined;
}

/**
 * Encodes a PNG frame sequence (frame_000000.png ...) and 48 kHz WAV audio into an
 * H.264/AAC yuv420p MP4 using FFmpeg argument arrays only (never shell strings)
 * with atomic .tmp.mp4 -> out.mp4 replacement (Section 3 & Section 10.4).
 */
export function encodeFramesToMp4(opts: EncodeFramesOptions): void {
  const { framesDir, audioPath, fps, outMp4Path } = opts;
  const crf = opts.crf ?? 18;

  if (!fs.existsSync(framesDir)) {
    throw new Error(`Frames directory not found: ${framesDir}`);
  }
  if (!fs.existsSync(audioPath)) {
    throw new Error(`Audio file not found: ${audioPath}`);
  }

  fs.mkdirSync(path.dirname(outMp4Path), { recursive: true });
  const ext = path.extname(outMp4Path) || ".mp4";
  const base = outMp4Path.slice(0, outMp4Path.length - ext.length);
  const tmpMp4Path = `${base}.tmp${ext}`;
  const inputPattern = path.join(framesDir, "frame_%06d.png");

  const args = [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-framerate",
    String(fps),
    "-start_number",
    "0",
    "-i",
    inputPattern,
    "-i",
    audioPath,
    "-map",
    "0:v:0",
    "-map",
    "1:a:0",
    "-c:v",
    "libx264",
    "-preset",
    "medium",
    "-crf",
    String(crf),
    "-pix_fmt",
    "yuv420p",
    "-r",
    String(fps),
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-ar",
    "48000",
    "-movflags",
    "+faststart",
    "-shortest",
    tmpMp4Path,
  ];

  execFileSync("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
  renameWithRetry(tmpMp4Path, outMp4Path);
}

function parseFrameRate(raw: string | undefined): number {
  if (!raw) return 0;
  const parts = raw.split("/");
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (den > 0 && Number.isFinite(num / den)) {
      return Number((num / den).toFixed(4));
    }
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? Number(parsed.toFixed(4)) : 0;
}

/**
 * Counts sustained black-frame intervals (>= 0.5s) using FFmpeg blackdetect filter
 * via argument array only (Section 15 Video QA).
 */
export function detectBlackDropouts(mp4Path: string): number {
  const args = [
    "-hide_banner",
    "-i",
    mp4Path,
    "-vf",
    "blackdetect=d=0.5:pix_th=0.05",
    "-an",
    "-f",
    "null",
    "-",
  ];
  try {
    // blackdetect logs to stderr
    const out = execFileSync("ffmpeg", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    const matches = out.match(/black_start:/g);
    return matches ? matches.length : 0;
  } catch (err) {
    const stderr =
      err && typeof err === "object" && "stderr" in err
        ? String((err as { stderr?: unknown }).stderr ?? "")
        : "";
    const matches = stderr.match(/black_start:/g);
    return matches ? matches.length : 0;
  }
}

export interface VerifyMp4Options {
  mp4Path: string;
  expectedWidth: number;
  expectedHeight: number;
  expectedFps: number;
  expectedFrames: number;
  skipBlackDetect?: boolean | undefined;
}

/**
 * Inspects rendered MP4 with ffprobe and verifies all Section 15 Video QA gates:
 * exact dimensions, yuv420p, fps, frame count, 48 kHz audio track, A/V drift <= 1 frame,
 * and zero sustained black dropouts.
 */
export function verifyRenderedMp4(opts: VerifyMp4Options): VideoQaReport {
  const { mp4Path, expectedWidth, expectedHeight, expectedFps, expectedFrames } = opts;

  if (!fs.existsSync(mp4Path)) {
    return {
      ok: false,
      width: 0,
      height: 0,
      fps: 0,
      pixFmt: "",
      videoDurationSec: 0,
      audioDurationSec: 0,
      avDriftSec: 0,
      hasAudio: false,
      audioSampleRate: 0,
      estimatedFrames: 0,
      blackDropouts: 0,
      issues: [`MP4 file missing: ${mp4Path}`],
    };
  }

  const raw = execFileSync(
    "ffprobe",
    ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", mp4Path],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );

  const parsed = JSON.parse(raw) as {
    streams?: Array<{
      codec_type?: string;
      width?: number;
      height?: number;
      pix_fmt?: string;
      avg_frame_rate?: string;
      r_frame_rate?: string;
      duration?: string;
      nb_frames?: string;
      sample_rate?: string;
    }>;
    format?: { duration?: string };
  };

  const streams = parsed.streams ?? [];
  const video = streams.find((s) => s.codec_type === "video");
  const audio = streams.find((s) => s.codec_type === "audio");
  const issues: string[] = [];

  if (!video) {
    issues.push("Missing video stream in MP4");
  }
  if (!audio) {
    issues.push("Missing audio stream in MP4");
  }

  const width = video?.width ?? 0;
  const height = video?.height ?? 0;
  const pixFmt = video?.pix_fmt ?? "";
  const fps = parseFrameRate(video?.avg_frame_rate ?? video?.r_frame_rate);
  const formatDur = Number(parsed.format?.duration ?? 0);
  const videoDurationSec = Number((Number(video?.duration ?? formatDur) || 0).toFixed(4));
  const audioDurationSec = Number((Number(audio?.duration ?? formatDur) || 0).toFixed(4));
  const avDriftSec = Number(Math.abs(videoDurationSec - audioDurationSec).toFixed(4));
  const audioSampleRate = Number(audio?.sample_rate ?? 0);

  const nbFramesRaw = Number(video?.nb_frames ?? 0);
  const estimatedFrames =
    Number.isFinite(nbFramesRaw) && nbFramesRaw > 0
      ? nbFramesRaw
      : Math.round(videoDurationSec * expectedFps);

  if (width !== expectedWidth || height !== expectedHeight) {
    issues.push(`Resolution ${width}x${height} != expected ${expectedWidth}x${expectedHeight}`);
  }
  if (pixFmt !== "yuv420p") {
    issues.push(`Pixel format '${pixFmt}' != expected 'yuv420p'`);
  }
  if (Math.abs(fps - expectedFps) > 0.1) {
    issues.push(`FPS ${fps} != expected ${expectedFps}`);
  }
  if (Math.abs(estimatedFrames - expectedFrames) > 2) {
    issues.push(`Frame count ${estimatedFrames} differs from expected ${expectedFrames}`);
  }
  if (audio && audioSampleRate !== 48000) {
    issues.push(`Audio sample rate ${audioSampleRate} Hz != expected 48000 Hz`);
  }

  // Max allowed A/V drift: 1 frame + tiny AAC frame padding tolerance (~0.025s -> <= 0.06s at 30fps)
  const maxAllowedDrift = Number((1 / expectedFps + 0.025).toFixed(4));
  if (audio && avDriftSec > maxAllowedDrift) {
    issues.push(`A/V drift ${avDriftSec}s exceeds 1-frame tolerance (${maxAllowedDrift}s)`);
  }

  const blackDropouts = opts.skipBlackDetect ? 0 : detectBlackDropouts(mp4Path);
  if (blackDropouts > 0) {
    issues.push(`Detected ${blackDropouts} sustained black-frame dropout(s)`);
  }

  return {
    ok: issues.length === 0,
    width,
    height,
    fps,
    pixFmt,
    videoDurationSec,
    audioDurationSec,
    avDriftSec,
    hasAudio: Boolean(audio),
    audioSampleRate,
    estimatedFrames,
    blackDropouts,
    issues,
  };
}
