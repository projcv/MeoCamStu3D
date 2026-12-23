import type { SayOverride } from "@meocam/schema";
import { buildDisplayToSpokenMap } from "./token-map.ts";

export interface AsrWord {
  word: string;
  start: number;
  end: number;
  probability: number;
}

export interface LocalAlignedWord {
  wordIndex: number;
  text: string;
  startSec: number;
  endSec: number;
  interpolated: boolean;
  confidence: number;
}

export interface LineAlignmentResult {
  words: LocalAlignedWord[];
  matchRatio: number;
  lowConfidence: boolean;
  matchedSpokenCount: number;
  totalSpokenCount: number;
}

function normalizeToken(token: string): string {
  return token
    .normalize("NFC")
    .toLowerCase()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
}

function stripDiacritics(token: string): string {
  return token
    .replaceAll("đ", "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min((prev[j] ?? 0) + 1, (curr[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + cost);
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j] ?? 0;
  }

  return prev[b.length] ?? Math.max(a.length, b.length);
}

export function tokenSimilarity(expectedRaw: string, actualRaw: string): number {
  const expected = normalizeToken(expectedRaw);
  const actual = normalizeToken(actualRaw);
  if (!expected || !actual) return 0;
  if (expected === actual) return 1.0;

  const expAscii = stripDiacritics(expected);
  const actAscii = stripDiacritics(actual);
  if (expAscii === actAscii) return 0.88;

  const maxLen = Math.max(expAscii.length, actAscii.length);
  const dist = levenshtein(expAscii, actAscii);
  const sim = 1 - dist / maxLen;
  return sim >= 0.55 ? Number((sim * 0.85).toFixed(4)) : 0;
}

interface SpokenTiming {
  startSec: number;
  endSec: number;
  matched: boolean;
  confidence: number;
}

/**
 * Aligns faster-whisper ASR words to expected spoken tokens using Needleman-Wunsch DP,
 * linearly interpolates unmatched tokens, maps back to display tokens (Section 10.2),
 * and flags lines below matchThreshold (default 0.65).
 */
export function alignLineWords(opts: {
  displayText: string;
  lineOverrides: readonly SayOverride[];
  asrWords: readonly AsrWord[];
  durationSec: number;
  matchThreshold?: number;
}): LineAlignmentResult {
  const threshold = opts.matchThreshold ?? 0.65;
  const safeDuration = Math.max(0.05, opts.durationSec);
  const map = buildDisplayToSpokenMap(opts.displayText, opts.lineOverrides);
  const spoken = map.spokenWords;
  const asr = opts.asrWords;

  const n = spoken.length;
  const m = asr.length;

  if (n === 0) {
    return {
      words: [],
      matchRatio: 1,
      lowConfidence: false,
      matchedSpokenCount: 0,
      totalSpokenCount: 0,
    };
  }

  // Needleman-Wunsch DP matrix: rows = expected spoken (0..n), cols = asr (0..m)
  const gapPenalty = -0.35;
  const cols = m + 1;
  const dp = new Float64Array((n + 1) * cols);
  // trace: 1 = diag (match/sub), 2 = up (skip expected), 3 = left (skip asr)
  const trace = new Uint8Array((n + 1) * cols);

  for (let i = 1; i <= n; i += 1) {
    dp[i * cols] = i * gapPenalty;
    trace[i * cols] = 2;
  }
  for (let j = 1; j <= m; j += 1) {
    dp[j] = j * gapPenalty;
    trace[j] = 3;
  }

  for (let i = 1; i <= n; i += 1) {
    const expWord = spoken[i - 1]!;
    for (let j = 1; j <= m; j += 1) {
      const actWord = asr[j - 1]!.word;
      const sim = tokenSimilarity(expWord, actWord);
      const matchScore = sim > 0 ? sim * 2.0 : -0.9;

      const diag = dp[(i - 1) * cols + (j - 1)]! + matchScore;
      const up = dp[(i - 1) * cols + j]! + gapPenalty;
      const left = dp[i * cols + (j - 1)]! + gapPenalty;

      if (diag >= up && diag >= left) {
        dp[i * cols + j] = diag;
        trace[i * cols + j] = 1;
      } else if (up >= left) {
        dp[i * cols + j] = up;
        trace[i * cols + j] = 2;
      } else {
        dp[i * cols + j] = left;
        trace[i * cols + j] = 3;
      }
    }
  }

  // Backtrack to assign matched ASR anchors
  const assigned: Array<SpokenTiming | null> = new Array(n).fill(null);
  let i = n;
  let j = m;
  let matchedSpokenCount = 0;

  while (i > 0 || j > 0) {
    const dir = trace[i * cols + j];
    if (i > 0 && j > 0 && dir === 1) {
      const sim = tokenSimilarity(spoken[i - 1]!, asr[j - 1]!.word);
      if (sim > 0) {
        const w = asr[j - 1]!;
        const startSec = Math.max(0, Math.min(safeDuration, w.start));
        const endSec = Math.max(startSec, Math.min(safeDuration, w.end));
        assigned[i - 1] = {
          startSec,
          endSec,
          matched: true,
          confidence: Number(Math.max(0, Math.min(1, w.probability * sim)).toFixed(4)),
        };
        matchedSpokenCount += 1;
      }
      i -= 1;
      j -= 1;
    } else if (i > 0 && (j === 0 || dir === 2)) {
      i -= 1;
    } else {
      j -= 1;
    }
  }

  // Linearly interpolate unmatched spoken tokens between neighboring anchors
  const resolved: SpokenTiming[] = new Array(n);
  let idx = 0;
  while (idx < n) {
    const current = assigned[idx];
    if (current) {
      resolved[idx] = current;
      idx += 1;
      continue;
    }

    const gapStart = idx;
    while (idx < n && !assigned[idx]) {
      idx += 1;
    }
    const gapEnd = idx - 1;
    const gapCount = gapEnd - gapStart + 1;

    const leftAnchor = gapStart > 0 ? resolved[gapStart - 1]!.endSec : 0;
    const rightAnchor = idx < n ? assigned[idx]!.startSec : safeDuration;
    const spanStart = Math.min(leftAnchor, rightAnchor);
    const spanEnd = Math.max(leftAnchor, rightAnchor);
    const step = (spanEnd - spanStart) / gapCount;

    for (let k = 0; k < gapCount; k += 1) {
      const s = spanStart + k * step;
      const e = k === gapCount - 1 ? spanEnd : spanStart + (k + 1) * step;
      resolved[gapStart + k] = {
        startSec: Number(s.toFixed(4)),
        endSec: Number(Math.max(s, e).toFixed(4)),
        matched: false,
        confidence: 0,
      };
    }
  }

  // Enforce monotonic non-decreasing boundaries
  let prevEnd = 0;
  for (let k = 0; k < n; k += 1) {
    const item = resolved[k]!;
    const startSec = Math.max(prevEnd, Math.min(safeDuration, item.startSec));
    const endSec = Math.max(startSec, Math.min(safeDuration, item.endSec));
    item.startSec = Number(startSec.toFixed(4));
    item.endSec = Number(endSec.toFixed(4));
    prevEnd = item.endSec;
  }

  // Map spoken tokens back to display tokens (captions ALWAYS use script text)
  const displayWords: LocalAlignedWord[] = map.spans.map((span) => {
    const slice = resolved.slice(span.spokenStart, span.spokenEnd + 1);
    const first = slice[0]!;
    const last = slice[slice.length - 1]!;
    const anyInterpolated = slice.some((s) => !s.matched);
    const avgConfidence =
      slice.reduce((acc, s) => acc + s.confidence, 0) / Math.max(1, slice.length);

    return {
      wordIndex: span.displayIndex,
      text: span.displayWord,
      startSec: first.startSec,
      endSec: Math.max(first.startSec, last.endSec),
      interpolated: anyInterpolated,
      confidence: Number(avgConfidence.toFixed(4)),
    };
  });

  const matchRatio = Number((matchedSpokenCount / n).toFixed(4));
  return {
    words: displayWords,
    matchRatio,
    lowConfidence: matchRatio < threshold,
    matchedSpokenCount,
    totalSpokenCount: n,
  };
}
