import type {
  SayOverride,
  ShotEvent,
  SkillCatalog,
  ValidationDiagnostic,
} from "@meocam/schema";
import { findNearestValid } from "./suggest.ts";

export interface DialogueParseResult {
  displayText: string;
  spokenText: string;
  displayWords: string[];
  overrides: SayOverride[];
  events: ShotEvent[];
  errors: ValidationDiagnostic[];
}

const VALID_MARKER_TYPES = ["sfx", "emotion", "action", "tts"] as const;

interface PendingMarker {
  type: "sfx" | "emotion" | "action";
  id: string;
  targetActor?: string;
  wordIndex: number;
}

/**
 * Parses one dialogue line per Section 9.2:
 * - [display|spoken]: left part must be a single word (no whitespace)
 * - {tts: cue}: inserts [cue] into spoken text only
 * - {sfx: id}, {emotion: id}, {action: id} (or actor.id): fires on next display word,
 *   or on the last display word if at line end
 */
export function parseDialogueLine(
  rawText: string,
  ctx: {
    lineId: string;
    lineNumber: number;
    speaker: string;
    catalog: SkillCatalog;
  },
): DialogueParseResult {
  const errors: ValidationDiagnostic[] = [];
  const displayParts: string[] = [];
  const spokenParts: string[] = [];
  const overrides: SayOverride[] = [];
  const pendingEvents: PendingMarker[] = [];

  let currentWordCount = 0;

  const pushPlainText = (chunk: string) => {
    const trimmed = chunk.trim();
    if (!trimmed) return;
    const words = trimmed.split(/\s+/).filter(Boolean);
    for (const w of words) {
      displayParts.push(w);
      spokenParts.push(w);
      currentWordCount += 1;
    }
  };

  let i = 0;
  let plainStart = 0;

  while (i < rawText.length) {
    const ch = rawText[i];

    if (ch === "{") {
      pushPlainText(rawText.slice(plainStart, i));
      const closeIdx = rawText.indexOf("}", i + 1);
      if (closeIdx === -1) {
        errors.push({
          severity: "error",
          line: ctx.lineNumber,
          code: "UNCLOSED_MARKER",
          message: "Unclosed '{...}' marker in dialogue line",
          badValue: rawText.slice(i),
        });
        plainStart = rawText.length;
        break;
      }

      const body = rawText.slice(i + 1, closeIdx).trim();
      const colonIdx = body.indexOf(":");
      if (colonIdx === -1) {
        errors.push({
          severity: "error",
          line: ctx.lineNumber,
          code: "INVALID_MARKER_SYNTAX",
          message: "Marker must follow '{type: value}' format",
          badValue: `{${body}}`,
          suggestion: "{sfx: <id>}",
        });
      } else {
        const rawType = body.slice(0, colonIdx).trim().toLowerCase();
        const rawVal = body.slice(colonIdx + 1).trim();

        if (rawType === "tts") {
          if (!rawVal) {
            errors.push({
              severity: "error",
              line: ctx.lineNumber,
              code: "EMPTY_TTS_CUE",
              message: "Empty cue inside {tts: ...}",
              badValue: `{${body}}`,
            });
          } else {
            spokenParts.push(`[${rawVal}]`);
          }
        } else if (rawType === "sfx") {
          if (!Object.prototype.hasOwnProperty.call(ctx.catalog.sfx, rawVal)) {
            const suggestion = findNearestValid(rawVal, Object.keys(ctx.catalog.sfx));
            errors.push({
              severity: "error",
              line: ctx.lineNumber,
              code: "UNKNOWN_SFX_ID",
              message: `Unknown sfx id '${rawVal}'`,
              badValue: rawVal,
              ...(suggestion ? { suggestion } : {}),
            });
          } else {
            pendingEvents.push({ type: "sfx", id: rawVal, wordIndex: currentWordCount });
          }
        } else if (rawType === "emotion" || rawType === "action") {
          let targetActor: string | undefined;
          let valueId = rawVal;

          if (rawVal.includes(".")) {
            const dotParts = rawVal.split(".");
            if (dotParts.length !== 2 || !dotParts[0] || !dotParts[1]) {
              errors.push({
                severity: "error",
                line: ctx.lineNumber,
                code: "INVALID_TARGET_SYNTAX",
                message: `Invalid targeted marker '${rawVal}' (expected 'actor.id')`,
                badValue: rawVal,
              });
              i = closeIdx + 1;
              plainStart = i;
              continue;
            }
            targetActor = dotParts[0].trim();
            valueId = dotParts[1].trim();
            if (!Object.prototype.hasOwnProperty.call(ctx.catalog.actors, targetActor)) {
              const suggestion = findNearestValid(targetActor, Object.keys(ctx.catalog.actors));
              errors.push({
                severity: "error",
                line: ctx.lineNumber,
                code: "UNKNOWN_ACTOR_ID",
                message: `Unknown target actor '${targetActor}' in {${rawType}: ${rawVal}}`,
                badValue: targetActor,
                ...(suggestion ? { suggestion } : {}),
              });
            }
          }

          const pool = rawType === "emotion" ? ctx.catalog.emotions : ctx.catalog.actions;
          if (!Object.prototype.hasOwnProperty.call(pool, valueId)) {
            const suggestion = findNearestValid(valueId, Object.keys(pool));
            errors.push({
              severity: "error",
              line: ctx.lineNumber,
              code: rawType === "emotion" ? "UNKNOWN_EMOTION_ID" : "UNKNOWN_ACTION_ID",
              message: `Unknown ${rawType} id '${valueId}'`,
              badValue: valueId,
              ...(suggestion ? { suggestion } : {}),
            });
          } else {
            pendingEvents.push({
              type: rawType,
              id: valueId,
              ...(targetActor ? { targetActor } : {}),
              wordIndex: currentWordCount,
            });
          }
        } else {
          const suggestion = findNearestValid(rawType, VALID_MARKER_TYPES);
          errors.push({
            severity: "error",
            line: ctx.lineNumber,
            code: "UNKNOWN_MARKER_TYPE",
            message: `Unknown marker type '${rawType}'`,
            badValue: rawType,
            ...(suggestion ? { suggestion } : {}),
          });
        }
      }

      i = closeIdx + 1;
      plainStart = i;
      continue;
    }

    if (ch === "[") {
      pushPlainText(rawText.slice(plainStart, i));
      const closeIdx = rawText.indexOf("]", i + 1);
      if (closeIdx === -1) {
        errors.push({
          severity: "error",
          line: ctx.lineNumber,
          code: "UNCLOSED_OVERRIDE",
          message: "Unclosed '[display|spoken]' override in dialogue line",
          badValue: rawText.slice(i),
        });
        plainStart = rawText.length;
        break;
      }

      const body = rawText.slice(i + 1, closeIdx);
      const pipeIdx = body.indexOf("|");
      if (pipeIdx === -1) {
        errors.push({
          severity: "error",
          line: ctx.lineNumber,
          code: "INVALID_OVERRIDE_SYNTAX",
          message: "Pronunciation override must use '[display|spoken]' syntax",
          badValue: `[${body}]`,
        });
      } else {
        const display = body.slice(0, pipeIdx).trim();
        const spoken = body.slice(pipeIdx + 1).trim();
        if (!display || !spoken) {
          errors.push({
            severity: "error",
            line: ctx.lineNumber,
            code: "EMPTY_OVERRIDE_PART",
            message: "Both display and spoken parts of '[display|spoken]' must be non-empty",
            badValue: `[${body}]`,
          });
        } else if (/\s/.test(display)) {
          errors.push({
            severity: "error",
            line: ctx.lineNumber,
            code: "MULTIWORD_OVERRIDE_DISPLAY",
            message: "The left (display) part of '[display|spoken]' must be a single word",
            badValue: display,
          });
        } else {
          const wordIdx = currentWordCount;
          displayParts.push(display);
          spokenParts.push(spoken);
          overrides.push({
            line: ctx.lineId,
            word: wordIdx,
            display,
            spoken,
          });
          currentWordCount += 1;
        }
      }

      i = closeIdx + 1;
      plainStart = i;
      continue;
    }

    i += 1;
  }

  pushPlainText(rawText.slice(plainStart));

  const displayWords = displayParts;
  const displayText = displayWords.join(" ");
  const spokenText = spokenParts.join(" ").replace(/\s+/g, " ").trim();

  if (displayWords.length === 0) {
    errors.push({
      severity: "error",
      line: ctx.lineNumber,
      code: "EMPTY_DIALOGUE_TEXT",
      message: "Dialogue line must contain at least one display word",
      badValue: rawText,
    });
  }

  // Clamp trailing markers to the last display word (Section 9.2)
  const lastWordIndex = Math.max(0, displayWords.length - 1);
  const events: ShotEvent[] = pendingEvents.map((ev) => ({
    line: ctx.lineId,
    word: Math.min(ev.wordIndex, lastWordIndex),
    type: ev.type,
    id: ev.id,
    ...(ev.targetActor ? { targetActor: ev.targetActor } : {}),
  }));

  return {
    displayText,
    spokenText,
    displayWords,
    overrides,
    events,
    errors,
  };
}
