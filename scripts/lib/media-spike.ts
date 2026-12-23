export interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  pix_fmt?: string;
  width?: number;
  height?: number;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  nb_frames?: string;
  sample_rate?: string;
  channels?: number;
  duration?: string;
}

export interface FfprobeFormat {
  duration?: string;
  size?: string;
}

export interface FfprobeOutput {
  streams?: FfprobeStream[];
  format?: FfprobeFormat;
}

export interface VideoQaExpectations {
  width: number;
  height: number;
  fps: number;
  minFrames: number;
  maxAvDriftSec: number;
}

export interface VideoQaResult {
  ok: boolean;
  errors: string[];
  width: number | null;
  height: number | null;
  fps: number | null;
  videoCodec: string | null;
  pixelFormat: string | null;
  frameCount: number | null;
  audioCodec: string | null;
  audioSampleRate: number | null;
  videoDurationSec: number | null;
  audioDurationSec: number | null;
  avDriftSec: number | null;
}

export function parseFrameRate(rate: string | undefined): number | null {
  if (!rate) return null;
  const trimmed = rate.trim();
  if (trimmed.includes("/")) {
    const [numStr, denStr] = trimmed.split("/");
    const num = Number(numStr);
    const den = Number(denStr);
    if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return null;
    return Number((num / den).toFixed(4));
  }
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

export function buildFfmpegEncodeArgs(opts: {
  framePattern: string;
  audioPath: string;
  outputPath: string;
  fps: number;
  durationSec: number;
  loopFrames?: boolean;
}): string[] {
  const inputVideoArgs = opts.loopFrames
    ? ["-stream_loop", "-1", "-framerate", String(opts.fps), "-i", opts.framePattern]
    : ["-framerate", String(opts.fps), "-i", opts.framePattern];

  return [
    "-y",
    ...inputVideoArgs,
    "-i",
    opts.audioPath,
    "-t",
    opts.durationSec.toFixed(4),
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-r",
    String(opts.fps),
    "-c:a",
    "aac",
    "-ar",
    "48000",
    "-ac",
    "2",
    "-b:a",
    "192k",
    "-movflags",
    "+faststart",
    "-shortest",
    opts.outputPath,
  ];
}

export function buildSyntheticSpikeArgs(opts: {
  outputPath: string;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
}): string[] {
  return [
    "-y",
    "-f",
    "lavfi",
    "-i",
    `testsrc2=size=${opts.width}x${opts.height}:rate=${opts.fps}:duration=${opts.durationSec}`,
    "-f",
    "lavfi",
    "-i",
    `sine=frequency=440:sample_rate=48000:duration=${opts.durationSec}`,
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-r",
    String(opts.fps),
    "-c:a",
    "aac",
    "-ar",
    "48000",
    "-ac",
    "2",
    "-b:a",
    "192k",
    "-movflags",
    "+faststart",
    opts.outputPath,
  ];
}

export function validateFfprobeOutput(
  probe: FfprobeOutput,
  expected: VideoQaExpectations,
): VideoQaResult {
  const errors: string[] = [];
  const streams = probe.streams ?? [];
  const video = streams.find((s) => s.codec_type === "video");
  const audio = streams.find((s) => s.codec_type === "audio");

  if (!video) {
    errors.push("Missing video stream");
  }
  if (!audio) {
    errors.push("Missing audio stream");
  }

  const width = video?.width ?? null;
  const height = video?.height ?? null;
  const fps = parseFrameRate(video?.avg_frame_rate) ?? parseFrameRate(video?.r_frame_rate);
  const videoCodec = video?.codec_name ?? null;
  const pixelFormat = video?.pix_fmt ?? null;
  const frameCount = video?.nb_frames ? Number.parseInt(video.nb_frames, 10) : null;
  const audioCodec = audio?.codec_name ?? null;
  const audioSampleRate = audio?.sample_rate ? Number.parseInt(audio.sample_rate, 10) : null;

  const videoDurationSec = video?.duration ? Number.parseFloat(video.duration) : null;
  const audioDurationSec = audio?.duration ? Number.parseFloat(audio.duration) : null;
  const avDriftSec =
    videoDurationSec !== null && audioDurationSec !== null
      ? Number(Math.abs(videoDurationSec - audioDurationSec).toFixed(4))
      : null;

  if (width !== expected.width || height !== expected.height) {
    errors.push(`Unexpected video size: ${width}x${height} (expected ${expected.width}x${expected.height})`);
  }
  if (fps === null || Math.abs(fps - expected.fps) > 0.05) {
    errors.push(`Unexpected fps: ${fps} (expected ${expected.fps})`);
  }
  if (videoCodec !== "h264") {
    errors.push(`Unexpected video codec: ${videoCodec} (expected h264)`);
  }
  if (pixelFormat !== "yuv420p") {
    errors.push(`Unexpected pixel format: ${pixelFormat} (expected yuv420p)`);
  }
  if (frameCount !== null && frameCount < expected.minFrames) {
    errors.push(`Too few frames: ${frameCount} (expected >= ${expected.minFrames})`);
  }
  if (audioCodec !== "aac") {
    errors.push(`Unexpected audio codec: ${audioCodec} (expected aac)`);
  }
  if (audioSampleRate !== 48000) {
    errors.push(`Unexpected audio sample rate: ${audioSampleRate} (expected 48000)`);
  }
  if (avDriftSec !== null && avDriftSec > expected.maxAvDriftSec) {
    errors.push(`A/V drift ${avDriftSec}s exceeds ${expected.maxAvDriftSec}s`);
  }

  return {
    ok: errors.length === 0,
    errors,
    width,
    height,
    fps,
    videoCodec,
    pixelFormat,
    frameCount,
    audioCodec,
    audioSampleRate,
    videoDurationSec,
    audioDurationSec,
    avDriftSec,
  };
}
