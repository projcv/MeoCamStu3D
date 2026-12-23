import type { SayOverride } from "@meocam/schema";

export interface DisplayTokenSpan {
  displayIndex: number;
  displayWord: string;
  spokenStart: number; // inclusive index into spokenWords
  spokenEnd: number;   // inclusive index into spokenWords
}

export interface DisplaySpokenMap {
  displayWords: string[];
  spokenWords: string[];
  spans: DisplayTokenSpan[];
}

/**
 * Strips VieNeu inline cue tags like [cười] or [thở dài] before word alignment.
 */
export function stripTtsCues(spokenText: string): string {
  return spokenText
    .replace(/\[[^\]]+\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Maps each display word (0..D-1) to one or more spoken words (0..S-1) using say.json overrides.
 * Example: display "2026" -> spoken ["hai", "nghìn", "không", "trăm", "hai", "mươi", "sáu"].
 */
export function buildDisplayToSpokenMap(
  displayText: string,
  lineOverrides: readonly SayOverride[],
): DisplaySpokenMap {
  const displayWords = displayText.trim().split(/\s+/).filter(Boolean);
  const overrideByWord = new Map<number, SayOverride>();
  for (const ov of lineOverrides) {
    overrideByWord.set(ov.word, ov);
  }

  const spokenWords: string[] = [];
  const spans: DisplayTokenSpan[] = [];

  for (let i = 0; i < displayWords.length; i += 1) {
    const displayWord = displayWords[i]!;
    const override = overrideByWord.get(i);
    const spokenStart = spokenWords.length;

    if (override) {
      const expanded = stripTtsCues(override.spoken).split(/\s+/).filter(Boolean);
      if (expanded.length > 0) {
        spokenWords.push(...expanded);
      } else {
        spokenWords.push(displayWord);
      }
    } else {
      spokenWords.push(displayWord);
    }

    const spokenEnd = spokenWords.length - 1;
    spans.push({
      displayIndex: i,
      displayWord,
      spokenStart,
      spokenEnd,
    });
  }

  return { displayWords, spokenWords, spans };
}
