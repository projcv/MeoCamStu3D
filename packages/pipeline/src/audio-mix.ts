import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { AudioConcatSegment } from "@meocam/timeline";
import { buildAtomicTempPath, renameWithRetry } from "./atomic-fs.ts";

export interface AudioProbeInfo {
  path: string;
  durationSec: number;
  sampleRate: number;
  channels: number;
  codecName: string;
}

function runExecFile(cmd: string, args: string[]): string {
  try {
    return execFileSync(cmd, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
  } catch (err) {
    const e = err as { stderr?: string | Buffer; message?: string };
    const stderrText =
      typeof e.stderr === "string"
        ? e.stderr
        : Buffer.isBuffer(e.stderr)
          ? e.stderr.toString("utf8")
          : "";
    throw new Error(`${cmd} failed: ${stderrText.trim() || e.message || String(err)}`);
  }
}

/**
 * Probes an audio file with ffprobe using argument arrays only (Section 10.4).
 */
export function probeAudioFile(audioPath: string): AudioProbeInfo {
  if (!fs.existsSync(audioPath)) {
    throw new Error(`Audio file does not exist: ${audioPath}`);
  }
  const stdout = runExecFile("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration:stream=codec_type,codec_name,sample_rate,channels",
    "-of",
    "json",
    audioPath,
  ]);
  const parsed = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      sample_rate?: string;
      channels?: number;
    }>;
  };
  const audioStream = parsed.streams?.find((s) => s.codec_type === "audio");
  if (!audioStream) {
    throw new Error(`No audio stream found in ${audioPath}`);
  }

  const durationSec = Number(Number(parsed.format?.duration ?? 0).toFixed(4));
  const sampleRate = Number(audioStream.sample_rate ?? 0);
  const channels = Number(audioStream.channels ?? 0);

  if (durationSec <= 0 || sampleRate <= 0) {
    throw new Error(
      `Invalid audio probe metrics for ${audioPath}: duration=${durationSec}, sampleRate=${sampleRate}`,
    );
  }

  return {
    path: audioPath,
    durationSec,
    sampleRate,
    channels,
    codecName: audioStream.codec_name ?? "unknown",
  };
}

/**
 * Prepares a per-line WAV for concatenation and alignment:
 * - Resamples to 48 kHz mono 16-bit PCM.
 * - Conservatively trims excess leading/trailing silence (-48 dB) while keeping
 *   40ms lead-in and 60ms release margins so initial/final consonants are never cut (Section 10.3).
 * - Falls back cleanly to untrimmed 48 kHz PCM if trimming ever collapses the clip.
 */
export function prepareLineWav(
  inputWavPath: string,
  outputWavPath: string,
): { probe: AudioProbeInfo; trimmed: boolean } {
  fs.mkdirSync(path.dirname(outputWavPath), { recursive: true });
  const tempPath = buildAtomicTempPath(outputWavPath);

  const trimFilter = [
    "aresample=48000",
    "aformat=sample_fmts=s16:channel_layouts=mono",
    "silenceremove=start_periods=1:start_duration=0.02:start_threshold=-48dB:start_silence=0.04",
    "areverse",
    "silenceremove=start_periods=1:start_duration=0.05:start_threshold=-48dB:start_silence=0.06",
    "areverse",
  ].join(",");

  let usedTrim = true;
  try {
    runExecFile("ffmpeg", [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      inputWavPath,
      "-af",
      trimFilter,
      "-ar",
      "48000",
      "-ac",
      "1",
      "-c:a",
      "pcm_s16le",
      tempPath,
    ]);

    const probe = probeAudioFile(tempPath);
    if (probe.durationSec >= 0.15) {
      renameWithRetry(tempPath, outputWavPath);
      return { probe: { ...probe, path: outputWavPath }, trimmed: true };
    }
    usedTrim = false;
  } catch {
    usedTrim = false;
  } finally {
    if (!usedTrim && fs.existsSync(tempPath)) {
      try {
        fs.unlinkSync(tempPath);
      } catch {
        // ignore
      }
    }
  }

  // Fallback: untrimmed 48 kHz mono PCM
  const fallbackTemp = buildAtomicTempPath(outputWavPath);
  try {
    runExecFile("ffmpeg", [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      inputWavPath,
      "-ar",
      "48000",
      "-ac",
      "1",
      "-c:a",
      "pcm_s16le",
      fallbackTemp,
    ]);
    const probe = probeAudioFile(fallbackTemp);
    renameWithRetry(fallbackTemp, outputWavPath);
    return { probe: { ...probe, path: outputWavPath }, trimmed: false };
  } catch (err) {
    if (fs.existsSync(fallbackTemp)) {
      try {
        fs.unlinkSync(fallbackTemp);
      } catch {
        // ignore
      }
    }
    throw err;
  }
}

/**
 * Concatenates line WAVs and exact silence pauses (0.2-0.4s / silent shots)
 * into a single 48 kHz PCM `vo.wav` via atomic temp file + rename.
 */
export function concatVoiceSegments(
  segments: readonly AudioConcatSegment[],
  outVoWavPath: string,
): AudioProbeInfo {
  if (segments.length === 0) {
    throw new Error("Cannot build vo.wav with zero audio segments");
  }

  fs.mkdirSync(path.dirname(outVoWavPath), { recursive: true });
  const tempPath = buildAtomicTempPath(outVoWavPath);

  const args: string[] = ["-y", "-hide_banner", "-loglevel", "error"];
  const filterParts: string[] = [];
  const concatLabels: string[] = [];
  let inputIdx = 0;

  segments.forEach((seg, segIdx) => {
    const label = `[seg${segIdx}]`;
    if (seg.type === "line") {
      args.push("-i", seg.wavPath);
      filterParts.push(
        `[${inputIdx}:a]aresample=48000,aformat=sample_fmts=s16:channel_layouts=mono,asetpts=PTS-STARTPTS${label}`,
      );
      inputIdx += 1;
    } else {
      const dur = Math.max(0.02, Number(seg.durationSec.toFixed(4)));
      filterParts.push(`anullsrc=r=48000:cl=mono:d=${dur},asetpts=PTS-STARTPTS${label}`);
    }
    concatLabels.push(label);
  });

  filterParts.push(`${concatLabels.join("")}concat=n=${segments.length}:v=0:a=1[vo]`);
  args.push(
    "-filter_complex",
    filterParts.join(";"),
    "-map",
    "[vo]",
    "-ar",
    "48000",
    "-ac",
    "1",
    "-c:a",
    "pcm_s16le",
    tempPath,
  );

  try {
    runExecFile("ffmpeg", args);
    const probe = probeAudioFile(tempPath);
    if (probe.sampleRate !== 48000) {
      throw new Error(`Expected vo.wav sampleRate 48000, got ${probe.sampleRate}`);
    }
    renameWithRetry(tempPath, outVoWavPath);
    return { ...probe, path: outVoWavPath };
  } catch (err) {
    if (fs.existsSync(tempPath)) {
      try {
        fs.unlinkSync(tempPath);
      } catch {
        // ignore
      }
    }
    throw err;
  }
}

export interface SfxMixTrack {
  path: string;
  timeSec: number;
  gainDb?: number;
}

export interface MixAudioOptions {
  voWavPath: string;
  outMixWavPath: string;
  totalDurationSec: number;
  sfxTracks?: readonly SfxMixTrack[] | undefined;
  musicPath?: string | undefined;
}

/**
 * Mixes voice (`vo.wav`) with optional timed SFX and ducked background music,
 * outputting 48 kHz WAV normalized to ~ -14 LUFS with true peak < -1 dB (Section 10.3).
 */
export function mixAndNormalizeAudio(opts: MixAudioOptions): AudioProbeInfo {
  fs.mkdirSync(path.dirname(opts.outMixWavPath), { recursive: true });
  const tempPath = buildAtomicTempPath(opts.outMixWavPath);

  const validSfx = (opts.sfxTracks ?? []).filter((s) => fs.existsSync(s.path));
  const hasMusic = Boolean(opts.musicPath && fs.existsSync(opts.musicPath));

  const args: string[] = ["-y", "-hide_banner", "-loglevel", "error", "-i", opts.voWavPath];
  const filterParts: string[] = [];

  // Normalize voice to stereo 48 kHz; split if music sidechain ducking is needed
  if (hasMusic) {
    filterParts.push(
      "[0:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asplit=2[vo_main][vo_sc]",
    );
  } else {
    filterParts.push("[0:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[vo_main]");
  }

  const mixInputs: string[] = ["[vo_main]"];
  let nextInputIdx = 1;

  for (let i = 0; i < validSfx.length; i += 1) {
    const sfx = validSfx[i]!;
    args.push("-i", sfx.path);
    const delayMs = Math.max(0, Math.round(sfx.timeSec * 1000));
    const gainDb = sfx.gainDb ?? -6;
    const label = `[sfx${i}]`;
    filterParts.push(
      `[${nextInputIdx}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${gainDb}dB,adelay=${delayMs}|${delayMs}${label}`,
    );
    mixInputs.push(label);
    nextInputIdx += 1;
  }

  if (hasMusic && opts.musicPath) {
    args.push("-stream_loop", "-1", "-i", opts.musicPath);
    const dur = Math.max(0.1, Number(opts.totalDurationSec.toFixed(4)));
    filterParts.push(
      `[${nextInputIdx}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=0:${dur},asetpts=PTS-STARTPTS,volume=-16dB[bgm_raw]`,
    );
    filterParts.push(
      "[bgm_raw][vo_sc]sidechaincompress=threshold=0.03:ratio=6:attack=20:release=250[bgm_ducked]",
    );
    mixInputs.push("[bgm_ducked]");
    nextInputIdx += 1;
  }

  if (mixInputs.length === 1) {
    filterParts.push("[vo_main]loudnorm=I=-14:TP=-1.5:LRA=11[out]");
  } else {
    filterParts.push(
      `${mixInputs.join("")}amix=inputs=${mixInputs.length}:duration=first:dropout_transition=0,volume=${mixInputs.length},loudnorm=I=-14:TP=-1.5:LRA=11[out]`,
    );
  }

  args.push(
    "-filter_complex",
    filterParts.join(";"),
    "-map",
    "[out]",
    "-ar",
    "48000",
    "-ac",
    "2",
    "-c:a",
    "pcm_s16le",
    tempPath,
  );

  try {
    runExecFile("ffmpeg", args);
    const probe = probeAudioFile(tempPath);
    if (probe.sampleRate !== 48000) {
      throw new Error(`Expected mix.wav sampleRate 48000, got ${probe.sampleRate}`);
    }
    renameWithRetry(tempPath, opts.outMixWavPath);
    return { ...probe, path: opts.outMixWavPath };
  } catch (err) {
    if (fs.existsSync(tempPath)) {
      try {
        fs.unlinkSync(tempPath);
      } catch {
        // ignore
      }
    }
    throw err;
  }
}
