import fs from "node:fs";
import type { WavQualityMetrics } from "@meocam/schema";
import { stripTtsCues } from "@meocam/timeline";

/**
 * Parses a standard PCM WAV file (16-bit or 32-bit integer) and computes
 * duration, RMS, peak, silence, and clipping quality metrics.
 */
export function analyzeWavFile(wavPath: string): WavQualityMetrics {
  if (!fs.existsSync(wavPath)) {
    throw new Error(`WAV file not found: ${wavPath}`);
  }
  const buf = fs.readFileSync(wavPath);
  if (buf.length < 44) {
    throw new Error(`WAV file too small (${buf.length} bytes): ${wavPath}`);
  }
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error(`Invalid WAV header: ${wavPath}`);
  }

  let offset = 12;
  let audioFormat = 1;
  let channels = 1;
  let sampleRate = 0;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString("ascii", offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;

    if (chunkId === "fmt " && bodyStart + 16 <= buf.length) {
      audioFormat = buf.readUInt16LE(bodyStart);
      channels = buf.readUInt16LE(bodyStart + 2);
      sampleRate = buf.readUInt32LE(bodyStart + 4);
      bitsPerSample = buf.readUInt16LE(bodyStart + 14);
    } else if (chunkId === "data") {
      dataOffset = bodyStart;
      dataSize = Math.min(chunkSize, buf.length - bodyStart);
      break;
    }

    offset = bodyStart + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || sampleRate <= 0 || channels <= 0) {
    throw new Error(`WAV missing fmt or data chunk: ${wavPath}`);
  }

  const sampleWidth = Math.max(1, Math.floor(bitsPerSample / 8));
  const bytesPerFrame = channels * sampleWidth;
  const nFrames = Math.floor(dataSize / bytesPerFrame);
  const durationSec = Number((nFrames / sampleRate).toFixed(4));

  if (nFrames === 0 || (audioFormat !== 1 && audioFormat !== 3) || (sampleWidth !== 2 && sampleWidth !== 4)) {
    return {
      durationSec,
      sampleRate,
      channels,
      sampleWidth,
      rms: null,
      peak: null,
      isSilent: nFrames === 0,
      isClipped: false,
    };
  }

  const totalSamples = nFrames * channels;
  let sumSq = 0;
  let peakNorm = 0;
  let clippedCount = 0;

  if (audioFormat === 1 && sampleWidth === 2) {
    const maxVal = 32767;
    const clipThreshold = maxVal * 0.995;
    for (let i = 0; i < totalSamples; i += 1) {
      const s = Math.abs(buf.readInt16LE(dataOffset + i * 2));
      const norm = s / maxVal;
      if (norm > peakNorm) peakNorm = norm;
      if (s >= clipThreshold) clippedCount += 1;
      sumSq += norm * norm;
    }
  } else if (audioFormat === 1 && sampleWidth === 4) {
    const maxVal = 2147483647;
    const clipThreshold = maxVal * 0.995;
    for (let i = 0; i < totalSamples; i += 1) {
      const s = Math.abs(buf.readInt32LE(dataOffset + i * 4));
      const norm = s / maxVal;
      if (norm > peakNorm) peakNorm = norm;
      if (s >= clipThreshold) clippedCount += 1;
      sumSq += norm * norm;
    }
  } else {
    // IEEE 32-bit float PCM
    for (let i = 0; i < totalSamples; i += 1) {
      const norm = Math.abs(buf.readFloatLE(dataOffset + i * 4));
      if (norm > peakNorm) peakNorm = norm;
      if (norm >= 0.995) clippedCount += 1;
      sumSq += norm * norm;
    }
  }

  const rms = Math.sqrt(sumSq / Math.max(totalSamples, 1));
  const clipRatio = clippedCount / Math.max(totalSamples, 1);

  return {
    durationSec,
    sampleRate,
    channels,
    sampleWidth,
    rms: Number(rms.toFixed(6)),
    peak: Number(peakNorm.toFixed(6)),
    isSilent: rms < 0.001,
    isClipped: clipRatio > 0.01,
  };
}

export function countSpokenWords(spokenText: string): number {
  const cleaned = stripTtsCues(spokenText);
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export interface WavQualityCheckResult {
  ok: boolean;
  reason?: string;
  metrics?: WavQualityMetrics;
}

/**
 * Validates TTS output per Section 10.1:
 * file exists, not silent, not clipped, and duration plausible for the word count.
 */
export function validateLineWavQuality(
  wavPath: string,
  spokenText: string,
  providedMetrics?: WavQualityMetrics,
): WavQualityCheckResult {
  if (!fs.existsSync(wavPath)) {
    return { ok: false, reason: `WAV file does not exist: ${wavPath}` };
  }
  const stat = fs.statSync(wavPath);
  if (stat.size < 44) {
    return { ok: false, reason: `WAV file is empty or truncated (${stat.size} bytes)` };
  }

  let metrics: WavQualityMetrics;
  try {
    metrics = providedMetrics ?? analyzeWavFile(wavPath);
  } catch (err) {
    return {
      ok: false,
      reason: `Failed to analyze WAV: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  if (metrics.isSilent) {
    return { ok: false, reason: `Audio is silent (rms=${metrics.rms ?? "null"})`, metrics };
  }
  if (metrics.isClipped) {
    return { ok: false, reason: `Audio is clipped (peak=${metrics.peak ?? "null"})`, metrics };
  }

  const wordCount = Math.max(1, countSpokenWords(spokenText));
  const minDurationSec = Math.max(0.2, Number((wordCount * 0.09).toFixed(3)));
  const maxDurationSec = Math.max(4.0, Number((wordCount * 1.45 + 2.5).toFixed(3)));

  if (metrics.durationSec < minDurationSec) {
    return {
      ok: false,
      reason: `Duration ${metrics.durationSec}s is implausibly short for ${wordCount} words (min ${minDurationSec}s)`,
      metrics,
    };
  }
  if (metrics.durationSec > maxDurationSec) {
    return {
      ok: false,
      reason: `Duration ${metrics.durationSec}s is implausibly long for ${wordCount} words (max ${maxDurationSec}s)`,
      metrics,
    };
  }

  return { ok: true, metrics };
}

/**
 * Creates a valid 16-bit mono PCM WAV buffer for FakeTtsProvider and tests.
 */
export function generateSyntheticWavBuffer(opts: {
  durationSec: number;
  sampleRate?: number;
  frequencyHz?: number;
  amplitude?: number;
  leadingSilenceSec?: number;
  trailingSilenceSec?: number;
}): Buffer {
  const sampleRate = opts.sampleRate ?? 48000;
  const freq = opts.frequencyHz ?? 240;
  const amp = opts.amplitude ?? 0.28;
  const leadSec = opts.leadingSilenceSec ?? 0;
  const trailSec = opts.trailingSilenceSec ?? 0;
  const totalFrames = Math.max(1, Math.round(opts.durationSec * sampleRate));
  const leadFrames = Math.round(leadSec * sampleRate);
  const trailStart = Math.max(leadFrames, totalFrames - Math.round(trailSec * sampleRate));

  const dataSize = totalFrames * 2;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < totalFrames; i += 1) {
    let val = 0;
    if (i >= leadFrames && i < trailStart && amp > 0) {
      const t = i / sampleRate;
      const env = 0.75 + 0.25 * Math.sin(2 * Math.PI * 3.5 * t);
      const raw = amp * env * (0.7 * Math.sin(2 * Math.PI * freq * t) + 0.3 * Math.sin(2 * Math.PI * freq * 2 * t));
      const clamped = Math.max(-1, Math.min(1, raw));
      val = Math.round(clamped * 32767);
    }
    buf.writeInt16LE(val, 44 + i * 2);
  }

  return buf;
}
