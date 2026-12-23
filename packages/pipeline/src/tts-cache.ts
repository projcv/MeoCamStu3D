import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { WavQualityMetrics } from "@meocam/schema";
import type { LocalAlignedWord } from "@meocam/timeline";
import { readJsonIfExists, writeJsonAtomic } from "./atomic-fs.ts";

export interface TtsCacheKeyInput {
  spokenText: string;
  voice: string;
  refAudio?: string | undefined;
  modelVersion: string;
  settings: Record<string, unknown>;
  take: number;
}

export interface AlignCacheKeyInput {
  wavSha256: string;
  spokenText: string;
  displayText: string;
  language: string;
  modelVersion: string;
}

export interface LineTakeRecord {
  take: number;
  cacheKey: string;
  rawWavFile: string;
  preparedWavFile: string;
  preparedWavSha256: string;
  voice: string;
  spokenText: string;
  durationSec: number;
  metrics: WavQualityMetrics;
  createdAt: string;
}

export interface LineCacheEntry {
  lineId: string;
  activeTake: number;
  takes: LineTakeRecord[];
}

export interface AlignmentCacheEntry {
  cacheKey: string;
  wavSha256: string;
  matchRatio: number;
  lowConfidence: boolean;
  localWords: LocalAlignedWord[];
  createdAt: string;
}

export interface TtsCacheManifest {
  version: 1;
  lines: Record<string, LineCacheEntry>;
  alignments: Record<string, AlignmentCacheEntry>;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(",")}]`;
  }
  const keys = Object.keys(value as Record<string, unknown>).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${stableStringify((value as Record<string, unknown>)[k])}`)
    .join(",")}}`;
}

/**
 * Deterministic SHA-256 cache key per Section 10.1:
 * hash(spoken text, voice, model version, settings, take).
 */
export function computeTtsCacheKey(input: TtsCacheKeyInput): string {
  const payload = stableStringify({
    spokenText: input.spokenText,
    voice: input.voice,
    refAudio: input.refAudio ?? null,
    modelVersion: input.modelVersion,
    settings: input.settings,
    take: input.take,
  });
  return crypto.createHash("sha256").update(payload, "utf8").digest("hex");
}

export function computeAlignCacheKey(input: AlignCacheKeyInput): string {
  const payload = stableStringify(input);
  return crypto.createHash("sha256").update(payload, "utf8").digest("hex");
}

export function hashFileSha256(filePath: string): string {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(buf).digest("hex");
}

export function loadTtsCacheManifest(manifestPath: string): TtsCacheManifest {
  const existing = readJsonIfExists<Partial<TtsCacheManifest>>(manifestPath);
  if (existing && existing.version === 1 && existing.lines && existing.alignments) {
    return {
      version: 1,
      lines: existing.lines,
      alignments: existing.alignments,
    };
  }
  return { version: 1, lines: {}, alignments: {} };
}

export function saveTtsCacheManifest(manifestPath: string, manifest: TtsCacheManifest): void {
  writeJsonAtomic(manifestPath, manifest);
}

/**
 * Looks up whether the line's active take already matches the exact cacheKey
 * and still has its prepared WAV file intact on disk.
 */
export function findValidCachedTake(
  manifest: TtsCacheManifest,
  audioDir: string,
  lineId: string,
  expectedCacheKey: string,
): LineTakeRecord | null {
  const entry = manifest.lines[lineId];
  if (!entry) return null;

  const activeRecord = entry.takes.find((t) => t.take === entry.activeTake);
  if (activeRecord && activeRecord.cacheKey === expectedCacheKey) {
    const prepPath = path.join(audioDir, activeRecord.preparedWavFile);
    if (fs.existsSync(prepPath)) {
      return activeRecord;
    }
  }

  // Also check if another stored take already matches the exact cacheKey
  const matchingTake = entry.takes.find(
    (t) => t.cacheKey === expectedCacheKey && fs.existsSync(path.join(audioDir, t.preparedWavFile)),
  );
  if (matchingTake) {
    entry.activeTake = matchingTake.take;
    return matchingTake;
  }

  return null;
}

export function getNextTakeNumber(manifest: TtsCacheManifest, lineId: string): number {
  const entry = manifest.lines[lineId];
  if (!entry || entry.takes.length === 0) return 1;
  return Math.max(...entry.takes.map((t) => t.take)) + 1;
}
