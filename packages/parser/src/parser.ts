import {
  ParsedProjectBundleSchema,
  SCHEMA_VERSION,
  toSafeSlug,
  type ParsedProjectBundle,
  type SayOverride,
  type ScriptLine,
  type Shot,
  type ShotActor,
  type ShotEvent,
  type SkillCatalog,
  type ValidationDiagnostic,
} from "@meocam/schema";
import { isMap, isPair, isScalar, LineCounter, parseDocument } from "yaml";
import { parseDialogueLine } from "./dialogue.ts";
import type { LoadedChannel, LoadedSkill } from "./loaders.ts";
import { findNearestValid } from "./suggest.ts";

export interface ParseContext {
  skills: Record<string, LoadedSkill>;
  channels: Record<string, LoadedChannel>;
  existingSlugs?: Iterable<string>;
}

export interface ParseStats {
  lineCount: number;
  shotCount: number;
  wordCount: number;
  estimatedDurationSec: number;
}

export interface ParseResult {
  ok: boolean;
  bundle: ParsedProjectBundle | null;
  errors: ValidationDiagnostic[];
  warnings: ValidationDiagnostic[];
  stats: ParseStats;
}

const FRONT_MATTER_ALLOWED_KEYS = ["title", "skill", "skillVersion", "channel", "voices", "seed"] as const;
const SHOT_DIRECTIVE_KEYS = ["scene", "camera", "actor", "duration"] as const;
const WORDS_PER_SECOND = 3.3;

function normalizeSmartQuotes(text: string): string {
  return text
    .replaceAll("\u201C", '"')
    .replaceAll("\u201D", '"')
    .replaceAll("\u2018", "'")
    .replaceAll("\u2019", "'");
}

function deterministicSeed(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function aspectToSize(aspect: "9:16" | "16:9"): { width: number; height: number } {
  return aspect === "16:9" ? { width: 1920, height: 1080 } : { width: 1080, height: 1920 };
}

interface IndexedLine {
  lineNumber: number; // 1-based line number in original raw file
  text: string;
}

function preprocessLines(rawInput: string): IndexedLine[] {
  // Strip UTF-8 BOM, normalize CRLF/CR -> LF, normalize Unicode to NFC (Section 9.3)
  const stripped = rawInput.startsWith("\uFEFF") ? rawInput.slice(1) : rawInput;
  const normalized = stripped.replace(/\r\n/g, "\n").replace(/\r/g, "\n").normalize("NFC");
  const lines: IndexedLine[] = normalized.split("\n").map((text, idx) => ({
    lineNumber: idx + 1,
    text,
  }));

  // Tolerate a whole file wrapped in ```markdown ... ``` fence while preserving line numbers
  let firstNonEmpty = 0;
  while (firstNonEmpty < lines.length && lines[firstNonEmpty]?.text.trim() === "") {
    firstNonEmpty += 1;
  }
  let lastNonEmpty = lines.length - 1;
  while (lastNonEmpty >= firstNonEmpty && lines[lastNonEmpty]?.text.trim() === "") {
    lastNonEmpty -= 1;
  }

  const startLine = lines[firstNonEmpty]?.text.trim() ?? "";
  const endLine = lines[lastNonEmpty]?.text.trim() ?? "";
  if (
    lastNonEmpty > firstNonEmpty &&
    /^```(?:markdown|md|yaml)?\s*$/i.test(startLine) &&
    /^```\s*$/.test(endLine)
  ) {
    return lines.slice(firstNonEmpty + 1, lastNonEmpty);
  }

  return lines;
}

export function parseVideoMarkdown(rawInput: string, ctx: ParseContext): ParseResult {
  const errors: ValidationDiagnostic[] = [];
  const warnings: ValidationDiagnostic[] = [];
  const lines = preprocessLines(rawInput);

  // Locate front matter --- ... ---
  let fmStartIdx = 0;
  while (fmStartIdx < lines.length && lines[fmStartIdx]?.text.trim() === "") {
    fmStartIdx += 1;
  }

  if (fmStartIdx >= lines.length || lines[fmStartIdx]?.text.trim() !== "---") {
    errors.push({
      severity: "error",
      line: lines[fmStartIdx]?.lineNumber ?? 1,
      code: "MISSING_FRONT_MATTER",
      message: "File must start with YAML front matter delimited by '---'",
    });
    return {
      ok: false,
      bundle: null,
      errors,
      warnings,
      stats: { lineCount: 0, shotCount: 0, wordCount: 0, estimatedDurationSec: 0 },
    };
  }

  let fmEndIdx = -1;
  for (let i = fmStartIdx + 1; i < lines.length; i += 1) {
    if (lines[i]?.text.trim() === "---") {
      fmEndIdx = i;
      break;
    }
  }

  if (fmEndIdx === -1) {
    errors.push({
      severity: "error",
      line: lines[fmStartIdx]?.lineNumber ?? 1,
      code: "UNCLOSED_FRONT_MATTER",
      message: "Front matter opening '---' is missing a closing '---'",
    });
    return {
      ok: false,
      bundle: null,
      errors,
      warnings,
      stats: { lineCount: 0, shotCount: 0, wordCount: 0, estimatedDurationSec: 0 },
    };
  }

  const fmContentLines = lines.slice(fmStartIdx + 1, fmEndIdx);
  const fmBaseLine = fmContentLines[0]?.lineNumber ?? (lines[fmStartIdx]?.lineNumber ?? 1) + 1;
  const fmText = fmContentLines.map((l) => normalizeSmartQuotes(l.text)).join("\n");

  const lineCounter = new LineCounter();
  const doc = parseDocument(fmText, {
    schema: "core",
    customTags: [],
    lineCounter,
    strict: true,
    uniqueKeys: true,
  });

  const offsetToLine = (offset: number | undefined): number => {
    if (offset === undefined) return fmBaseLine;
    const pos = lineCounter.linePos(offset);
    return fmBaseLine + pos.line - 1;
  };

  for (const yamlErr of doc.errors) {
    const startOffset = yamlErr.pos?.[0];
    errors.push({
      severity: "error",
      line: offsetToLine(startOffset),
      code: "YAML_SYNTAX_ERROR",
      message: `Front matter YAML error: ${yamlErr.message.split("\n")[0] ?? yamlErr.message}`,
    });
  }

  const keyLines = new Map<string, number>();
  if (isMap(doc.contents)) {
    for (const item of doc.contents.items) {
      if (isPair(item) && isScalar(item.key)) {
        const keyStr = String(item.key.value ?? "");
        const keyLine = offsetToLine(item.key.range?.[0]);
        keyLines.set(keyStr, keyLine);

        if (!(FRONT_MATTER_ALLOWED_KEYS as readonly string[]).includes(keyStr)) {
          const suggestion = findNearestValid(keyStr, FRONT_MATTER_ALLOWED_KEYS);
          errors.push({
            severity: "error",
            line: keyLine,
            code: "UNKNOWN_FRONT_MATTER_KEY",
            message: `Unknown front matter key '${keyStr}'`,
            badValue: keyStr,
            ...(suggestion ? { suggestion } : {}),
          });
        }
      }
    }
  } else {
    errors.push({
      severity: "error",
      line: fmBaseLine,
      code: "INVALID_FRONT_MATTER",
      message: "Front matter must be a YAML mapping (key: value)",
    });
  }

  const fmObj = (doc.errors.length === 0 && isMap(doc.contents) ? (doc.toJS() as Record<string, unknown>) : {}) ?? {};

  const title = typeof fmObj["title"] === "string" ? fmObj["title"].trim() : "";
  if (!title) {
    errors.push({
      severity: "error",
      line: keyLines.get("title") ?? fmBaseLine,
      code: "MISSING_TITLE",
      message: "Front matter requires a non-empty 'title'",
    });
  }

  const skillId = typeof fmObj["skill"] === "string" ? fmObj["skill"].trim() : "";
  const skillVersion = typeof fmObj["skillVersion"] === "string" ? fmObj["skillVersion"].trim() : "";
  const channelId = typeof fmObj["channel"] === "string" ? fmObj["channel"].trim() : "";

  const availableSkillIds = Object.keys(ctx.skills);
  const loadedSkill = skillId ? ctx.skills[skillId] : undefined;
  if (!skillId) {
    errors.push({
      severity: "error",
      line: keyLines.get("skill") ?? fmBaseLine,
      code: "MISSING_SKILL",
      message: "Front matter requires 'skill'",
      ...(availableSkillIds[0] ? { suggestion: availableSkillIds[0] } : {}),
    });
  } else if (!loadedSkill) {
    const suggestion = findNearestValid(skillId, availableSkillIds);
    errors.push({
      severity: "error",
      line: keyLines.get("skill") ?? fmBaseLine,
      code: "UNKNOWN_SKILL",
      message: `Unknown skill '${skillId}'`,
      badValue: skillId,
      ...(suggestion ? { suggestion } : {}),
    });
  } else if (!loadedSkill.enabled) {
    errors.push({
      severity: "error",
      line: keyLines.get("skill") ?? fmBaseLine,
      code: "DISABLED_SKILL",
      message: `Skill '${skillId}' is disabled: ${loadedSkill.reason}`,
      badValue: skillId,
    });
  }

  if (!skillVersion) {
    errors.push({
      severity: "error",
      line: keyLines.get("skillVersion") ?? fmBaseLine,
      code: "MISSING_SKILL_VERSION",
      message: "Front matter requires 'skillVersion'",
      ...(loadedSkill?.enabled ? { suggestion: loadedSkill.manifest.version } : {}),
    });
  } else if (!/^\d+\.\d+\.\d+$/.test(skillVersion)) {
    errors.push({
      severity: "error",
      line: keyLines.get("skillVersion") ?? fmBaseLine,
      code: "INVALID_SKILL_VERSION",
      message: `Invalid skillVersion '${skillVersion}' (expected x.y.z)`,
      badValue: skillVersion,
      ...(loadedSkill?.enabled ? { suggestion: loadedSkill.manifest.version } : {}),
    });
  } else if (loadedSkill?.enabled && skillVersion !== loadedSkill.manifest.version) {
    // Section 12: compare skillVersion, warn, never rewrite silently
    warnings.push({
      severity: "warning",
      line: keyLines.get("skillVersion") ?? fmBaseLine,
      code: "SKILL_VERSION_MISMATCH",
      message: `Script targets skillVersion '${skillVersion}', installed skill '${skillId}' is '${loadedSkill.manifest.version}'`,
      badValue: skillVersion,
      suggestion: loadedSkill.manifest.version,
    });
  }

  const availableChannelIds = Object.keys(ctx.channels);
  const loadedChannel = channelId ? ctx.channels[channelId] : undefined;
  if (!channelId) {
    errors.push({
      severity: "error",
      line: keyLines.get("channel") ?? fmBaseLine,
      code: "MISSING_CHANNEL",
      message: "Front matter requires 'channel'",
      ...(availableChannelIds[0] ? { suggestion: availableChannelIds[0] } : {}),
    });
  } else if (!loadedChannel) {
    const suggestion = findNearestValid(channelId, availableChannelIds);
    errors.push({
      severity: "error",
      line: keyLines.get("channel") ?? fmBaseLine,
      code: "UNKNOWN_CHANNEL",
      message: `Unknown channel '${channelId}'`,
      badValue: channelId,
      ...(suggestion ? { suggestion } : {}),
    });
  }

  const voices: Record<string, string> = {};
  const rawVoices = fmObj["voices"];
  if (!rawVoices || typeof rawVoices !== "object" || Array.isArray(rawVoices)) {
    errors.push({
      severity: "error",
      line: keyLines.get("voices") ?? fmBaseLine,
      code: "MISSING_VOICES",
      message: "Front matter requires a 'voices' mapping (speaker: voiceId)",
    });
  } else {
    for (const [speaker, voiceId] of Object.entries(rawVoices as Record<string, unknown>)) {
      if (typeof voiceId !== "string" || voiceId.trim().length === 0) {
        errors.push({
          severity: "error",
          line: keyLines.get("voices") ?? fmBaseLine,
          code: "INVALID_VOICE_VALUE",
          message: `Voice entry for speaker '${speaker}' must be a non-empty string`,
          badValue: String(voiceId ?? ""),
        });
      } else {
        voices[speaker.trim()] = voiceId.trim();
      }
    }
  }

  let explicitSeed: number | undefined;
  if (fmObj["seed"] !== undefined) {
    if (typeof fmObj["seed"] === "number" && Number.isInteger(fmObj["seed"]) && fmObj["seed"] >= 0) {
      explicitSeed = fmObj["seed"];
    } else {
      errors.push({
        severity: "error",
        line: keyLines.get("seed") ?? fmBaseLine,
        code: "INVALID_SEED",
        message: "Front matter 'seed' must be a non-negative integer",
        badValue: String(fmObj["seed"]),
      });
    }
  }

  // Stop body catalog validation only if skill is missing/disabled (still report body syntax issues if possible)
  const catalog = loadedSkill?.enabled ? loadedSkill.catalog : null;

  // --- Parse Body Shots (## ...) ---
  interface RawShot {
    id: string;
    title: string;
    headingLine: number;
    scene?: { value: string; line: number };
    camera?: { value: string; line: number };
    duration?: { value: number; line: number };
    actorDirectives: Array<{ raw: string; line: number }>;
    dialogues: Array<{ speaker: string; text: string; line: number }>;
  }

  const rawShots: RawShot[] = [];
  let currentShot: RawShot | null = null;

  for (let i = fmEndIdx + 1; i < lines.length; i += 1) {
    const item = lines[i];
    if (!item) continue;
    const trimmed = item.text.trim();
    if (!trimmed) continue;

    // Shot heading: ## ...
    if (/^##\s+/.test(trimmed)) {
      const shotTitle = trimmed.replace(/^##\s+/, "").trim();
      currentShot = {
        id: `s${rawShots.length + 1}`,
        title: shotTitle || `Cảnh ${rawShots.length + 1}`,
        headingLine: item.lineNumber,
        actorDirectives: [],
        dialogues: [],
      };
      rawShots.push(currentShot);
      continue;
    }

    if (!currentShot) {
      errors.push({
        severity: "error",
        line: item.lineNumber,
        code: "CONTENT_BEFORE_FIRST_SHOT",
        message: "Content found before the first '## Cảnh' heading",
        badValue: trimmed,
      });
      continue;
    }

    // Dialogue line: > speaker: text
    if (trimmed.startsWith(">")) {
      const withoutArrow = trimmed.slice(1).trim();
      const colonIdx = withoutArrow.indexOf(":");
      if (colonIdx === -1) {
        errors.push({
          severity: "error",
          line: item.lineNumber,
          code: "INVALID_DIALOGUE_SYNTAX",
          message: "Dialogue line must follow '> speaker: text'",
          badValue: trimmed,
        });
        continue;
      }
      const speaker = withoutArrow.slice(0, colonIdx).trim();
      const text = withoutArrow.slice(colonIdx + 1).trim();
      if (!speaker) {
        errors.push({
          severity: "error",
          line: item.lineNumber,
          code: "MISSING_SPEAKER",
          message: "Dialogue line is missing speaker id before ':'",
          badValue: trimmed,
        });
        continue;
      }
      currentShot.dialogues.push({ speaker, text, line: item.lineNumber });
      continue;
    }

    // Key: value directive inside a shot
    const normalizedDirective = normalizeSmartQuotes(trimmed);
    const colonIdx = normalizedDirective.indexOf(":");
    if (colonIdx === -1) {
      errors.push({
        severity: "error",
        line: item.lineNumber,
        code: "UNEXPECTED_LINE",
        message: "Unexpected line inside shot (expected 'scene:', 'camera:', 'actor:', 'duration:', or '> speaker:')",
        badValue: trimmed,
      });
      continue;
    }

    const key = normalizedDirective.slice(0, colonIdx).trim().toLowerCase();
    const val = normalizedDirective.slice(colonIdx + 1).trim();

    if (key === "scene") {
      currentShot.scene = { value: val, line: item.lineNumber };
    } else if (key === "camera") {
      currentShot.camera = { value: val, line: item.lineNumber };
    } else if (key === "actor") {
      currentShot.actorDirectives.push({ raw: val, line: item.lineNumber });
    } else if (key === "duration") {
      const num = Number(val);
      if (!val || !Number.isFinite(num) || num <= 0) {
        errors.push({
          severity: "error",
          line: item.lineNumber,
          code: "INVALID_DURATION",
          message: `'duration' must be a positive number of seconds, got '${val}'`,
          badValue: val,
        });
      } else {
        currentShot.duration = { value: num, line: item.lineNumber };
      }
    } else {
      const suggestion = findNearestValid(key, SHOT_DIRECTIVE_KEYS);
      errors.push({
        severity: "error",
        line: item.lineNumber,
        code: "UNKNOWN_SHOT_KEY",
        message: `Unknown shot key '${key}'`,
        badValue: key,
        ...(suggestion ? { suggestion } : {}),
      });
    }
  }

  if (rawShots.length === 0) {
    errors.push({
      severity: "error",
      line: lines[fmEndIdx]?.lineNumber ?? 1,
      code: "NO_SHOTS",
      message: "Script must contain at least one shot starting with '##'",
    });
  }

  // --- Resolve carry-over state, validate catalog IDs, build lines/say/shots ---
  const scriptLines: ScriptLine[] = [];
  const sayOverrides: SayOverride[] = [];
  const spokenLines: Record<string, string> = {};
  const shots: Shot[] = [];

  let prevScene: string | null = null;
  let prevCamera: string | null = null;
  let prevActors: ShotActor[] = [];
  let totalWords = 0;
  let totalEstimatedSec = 0;

  for (let shotIdx = 0; shotIdx < rawShots.length; shotIdx += 1) {
    const raw = rawShots[shotIdx];
    if (!raw) continue;

    // Scene carry-over
    let resolvedScene: string | null = prevScene;
    if (raw.scene) {
      resolvedScene = raw.scene.value;
      if (catalog && !Object.prototype.hasOwnProperty.call(catalog.scenes, resolvedScene)) {
        const suggestion = findNearestValid(resolvedScene, Object.keys(catalog.scenes));
        errors.push({
          severity: "error",
          line: raw.scene.line,
          code: "UNKNOWN_SCENE_ID",
          message: `Unknown scene id '${resolvedScene}'`,
          badValue: resolvedScene,
          ...(suggestion ? { suggestion } : {}),
        });
      }
    } else if (!resolvedScene) {
      errors.push({
        severity: "error",
        line: raw.headingLine,
        code: "MISSING_INITIAL_SCENE",
        message: "First shot must specify 'scene: <id>'",
        ...(catalog ? { suggestion: Object.keys(catalog.scenes)[0] } : {}),
      });
    }

    // Camera carry-over
    let resolvedCamera: string | null = prevCamera;
    if (raw.camera) {
      resolvedCamera = raw.camera.value;
      if (catalog && !Object.prototype.hasOwnProperty.call(catalog.cameras, resolvedCamera)) {
        const suggestion = findNearestValid(resolvedCamera, Object.keys(catalog.cameras));
        errors.push({
          severity: "error",
          line: raw.camera.line,
          code: "UNKNOWN_CAMERA_ID",
          message: `Unknown camera id '${resolvedCamera}'`,
          badValue: resolvedCamera,
          ...(suggestion ? { suggestion } : {}),
        });
      }
    } else if (!resolvedCamera) {
      errors.push({
        severity: "error",
        line: raw.headingLine,
        code: "MISSING_INITIAL_CAMERA",
        message: "First shot must specify 'camera: <id>'",
        ...(catalog ? { suggestion: Object.keys(catalog.cameras)[0] } : {}),
      });
    }

    // Adjacent camera warning (Section 9.4)
    if (shotIdx > 0 && resolvedCamera && prevCamera && resolvedCamera === prevCamera) {
      warnings.push({
        severity: "warning",
        line: raw.camera?.line ?? raw.headingLine,
        code: "SAME_ADJACENT_CAMERA",
        message: `Shot '${raw.title}' uses the same camera '${resolvedCamera}' as the previous shot (Section 9.4 recommends changing framing between adjacent shots)`,
      });
    }

    // Actor cast rules (Section 9.2):
    // - If shot has any actor directive, replace whole cast.
    // - If actor: none, empty cast.
    // - If no actor directive, carry over previous cast.
    let resolvedActors: ShotActor[] = prevActors.map((a) => ({ ...a }));
    if (raw.actorDirectives.length > 0) {
      const hasNone = raw.actorDirectives.some((d) => d.raw.toLowerCase() === "none");
      if (hasNone && raw.actorDirectives.length > 1) {
        const extraLine = raw.actorDirectives.find((d) => d.raw.toLowerCase() !== "none")?.line ?? raw.headingLine;
        errors.push({
          severity: "error",
          line: extraLine,
          code: "CONFLICTING_ACTOR_NONE",
          message: "'actor: none' cannot be combined with other 'actor:' lines in the same shot",
        });
      }

      if (hasNone) {
        resolvedActors = [];
      } else {
        resolvedActors = [];
        for (const directive of raw.actorDirectives) {
          const parts = directive.raw.split("|").map((p) => p.trim());
          if (parts.length !== 4 || parts.some((p) => p.length === 0)) {
            errors.push({
              severity: "error",
              line: directive.line,
              code: "INVALID_ACTOR_SYNTAX",
              message: "Actor directive must follow 'actor: id | slot | action | emotion' (or 'actor: none')",
              badValue: directive.raw,
            });
            continue;
          }
          const [actorId, slot, action, emotion] = parts as [string, string, string, string];
          if (catalog) {
            if (!Object.prototype.hasOwnProperty.call(catalog.actors, actorId)) {
              const suggestion = findNearestValid(actorId, Object.keys(catalog.actors));
              errors.push({
                severity: "error",
                line: directive.line,
                code: "UNKNOWN_ACTOR_ID",
                message: `Unknown actor id '${actorId}'`,
                badValue: actorId,
                ...(suggestion ? { suggestion } : {}),
              });
            }
            if (!Object.prototype.hasOwnProperty.call(catalog.slots, slot)) {
              const suggestion = findNearestValid(slot, Object.keys(catalog.slots));
              errors.push({
                severity: "error",
                line: directive.line,
                code: "UNKNOWN_SLOT_ID",
                message: `Unknown slot id '${slot}'`,
                badValue: slot,
                ...(suggestion ? { suggestion } : {}),
              });
            }
            if (!Object.prototype.hasOwnProperty.call(catalog.actions, action)) {
              const suggestion = findNearestValid(action, Object.keys(catalog.actions));
              errors.push({
                severity: "error",
                line: directive.line,
                code: "UNKNOWN_ACTION_ID",
                message: `Unknown action id '${action}'`,
                badValue: action,
                ...(suggestion ? { suggestion } : {}),
              });
            }
            if (!Object.prototype.hasOwnProperty.call(catalog.emotions, emotion)) {
              const suggestion = findNearestValid(emotion, Object.keys(catalog.emotions));
              errors.push({
                severity: "error",
                line: directive.line,
                code: "UNKNOWN_EMOTION_ID",
                message: `Unknown emotion id '${emotion}'`,
                badValue: emotion,
                ...(suggestion ? { suggestion } : {}),
              });
            }
          }
          resolvedActors.push({ id: actorId, slot, action, emotion });
        }
      }
    }

    // Section 7 viewing-angle enforcement: reject camera presets that break character allowedAngles
    const cameraAngle = resolvedCamera && catalog?.cameraAngles ? catalog.cameraAngles[resolvedCamera] : undefined;
    if (cameraAngle && loadedChannel) {
      for (const actor of resolvedActors) {
        const profile = loadedChannel.characters[actor.id];
        if (profile && !profile.allowedAngles.includes(cameraAngle)) {
          const allowedCameras = Object.entries(catalog?.cameraAngles ?? {})
            .filter(([, ang]) => profile.allowedAngles.includes(ang))
            .map(([camId]) => camId);
          errors.push({
            severity: "error",
            line: raw.camera?.line ?? raw.headingLine,
            code: "DISALLOWED_CAMERA_ANGLE",
            message: `Camera '${resolvedCamera}' uses angle '${cameraAngle}', which is not allowed for character '${actor.id}' (allowed: ${profile.allowedAngles.join(", ")})`,
            badValue: resolvedCamera ?? "",
            ...(allowedCameras[0] ? { suggestion: allowedCameras[0] } : {}),
          });
        }
      }
    }

    // Duration vs dialogue rules (Section 9.2)
    const hasDialogue = raw.dialogues.length > 0;
    if (hasDialogue && raw.duration) {
      errors.push({
        severity: "error",
        line: raw.duration.line,
        code: "FORBIDDEN_DURATION_WITH_DIALOGUE",
        message: "'duration:' is forbidden on a shot that has dialogue lines",
        badValue: String(raw.duration.value),
      });
    }
    if (!hasDialogue && !raw.duration) {
      errors.push({
        severity: "error",
        line: raw.headingLine,
        code: "MISSING_DURATION_WITHOUT_DIALOGUE",
        message: "Shot without dialogue must specify 'duration: <seconds>'",
        suggestion: "duration: 2",
      });
    }

    const shotEvents: ShotEvent[] = [];
    let firstLineIdInShot: string | null = null;
    let shotWords = 0;

    for (const dlg of raw.dialogues) {
      if (!Object.prototype.hasOwnProperty.call(voices, dlg.speaker)) {
        const suggestion = findNearestValid(dlg.speaker, Object.keys(voices));
        errors.push({
          severity: "error",
          line: dlg.line,
          code: "SPEAKER_MISSING_VOICE",
          message: `Speaker '${dlg.speaker}' has no voice entry in front matter 'voices'`,
          badValue: dlg.speaker,
          ...(suggestion ? { suggestion } : {}),
        });
      }

      const lineId = `l${scriptLines.length + 1}`;
      if (firstLineIdInShot === null) {
        firstLineIdInShot = lineId;
      }

      if (catalog) {
        const parsedLine = parseDialogueLine(dlg.text, {
          lineId,
          lineNumber: dlg.line,
          speaker: dlg.speaker,
          catalog,
        });
        errors.push(...parsedLine.errors);

        if (parsedLine.displayWords.length > 18) {
          warnings.push({
            severity: "warning",
            line: dlg.line,
            code: "LONG_DIALOGUE_LINE",
            message: `Dialogue line has ${parsedLine.displayWords.length} words (recommended <= 18 words per Section 9.4)`,
          });
        }

        // First line hook timing warning (~3s)
        if (scriptLines.length === 0) {
          const hookSec = parsedLine.displayWords.length / WORDS_PER_SECOND;
          if (hookSec > 3.5) {
            warnings.push({
              severity: "warning",
              line: dlg.line,
              code: "SLOW_HOOK",
              message: `Opening line estimated at ${hookSec.toFixed(1)}s (Section 9.4 recommends a hook understood within ~3s)`,
            });
          }
        }

        scriptLines.push({
          id: lineId,
          speaker: dlg.speaker,
          text: parsedLine.displayText || dlg.text,
        });
        spokenLines[lineId] = parsedLine.spokenText || parsedLine.displayText || dlg.text;
        sayOverrides.push(...parsedLine.overrides);
        shotEvents.push(...parsedLine.events);
        shotWords += parsedLine.displayWords.length;
        totalWords += parsedLine.displayWords.length;
      }
    }

    const shotEstimatedSec = hasDialogue ? shotWords / WORDS_PER_SECOND : (raw.duration?.value ?? 0);
    totalEstimatedSec += shotEstimatedSec;

    if (shotEstimatedSec > 0 && (shotEstimatedSec < 2 || shotEstimatedSec > 5)) {
      warnings.push({
        severity: "warning",
        line: raw.headingLine,
        code: "SHOT_PACING",
        message: `Shot '${raw.title}' estimated at ${shotEstimatedSec.toFixed(1)}s (Section 9.4 target is 2-5s per shot)`,
      });
    }

    shots.push({
      id: raw.id,
      title: raw.title,
      from: firstLineIdInShot ? { line: firstLineIdInShot, word: 0 } : null,
      durationSec: firstLineIdInShot ? null : (raw.duration?.value ?? null),
      scene: resolvedScene ?? "",
      camera: resolvedCamera ?? "",
      actors: resolvedActors,
      events: shotEvents,
    });

    prevScene = resolvedScene;
    prevCamera = resolvedCamera;
    prevActors = resolvedActors;
  }

  // Total duration limits warning (Section 9.4)
  if (loadedSkill?.enabled && totalEstimatedSec > 0) {
    const { min, max } = loadedSkill.manifest.duration;
    if (totalEstimatedSec < min || totalEstimatedSec > max) {
      warnings.push({
        severity: "warning",
        line: keyLines.get("title") ?? fmBaseLine,
        code: "TOTAL_DURATION_RANGE",
        message: `Estimated video duration is ${totalEstimatedSec.toFixed(1)}s (skill '${loadedSkill.id}' target range: ${min}-${max}s)`,
      });
    }
  }

  // Sort diagnostics by line number for readability
  errors.sort((a, b) => a.line - b.line);
  warnings.sort((a, b) => a.line - b.line);

  const stats: ParseStats = {
    lineCount: scriptLines.length,
    shotCount: shots.length,
    wordCount: totalWords,
    estimatedDurationSec: Number(totalEstimatedSec.toFixed(2)),
  };

  if (errors.length > 0 || !loadedSkill?.enabled || !loadedChannel) {
    return { ok: false, bundle: null, errors, warnings, stats };
  }

  const slug = toSafeSlug(title, ctx.existingSlugs);
  const candidateBundle: ParsedProjectBundle = {
    project: {
      schemaVersion: SCHEMA_VERSION,
      slug,
      title,
      channelId: loadedChannel.id,
      skillId: loadedSkill.id,
      skillVersion,
      fps: 30,
      size: aspectToSize(loadedChannel.config.aspect),
      voices,
      seed: explicitSeed ?? deterministicSeed(`${slug}:${title}`),
    },
    script: { lines: scriptLines },
    say: { overrides: sayOverrides, spokenLines },
    shots: { shots },
  };

  const finalCheck = ParsedProjectBundleSchema.safeParse(candidateBundle);
  if (!finalCheck.success) {
    for (const issue of finalCheck.error.issues) {
      errors.push({
        severity: "error",
        line: 1,
        code: "SCHEMA_VALIDATION_ERROR",
        message: `${issue.path.join(".") || "project"}: ${issue.message}`,
      });
    }
    return { ok: false, bundle: null, errors, warnings, stats };
  }

  return {
    ok: true,
    bundle: finalCheck.data,
    errors,
    warnings,
    stats,
  };
}

export interface FormatErrorsForAuthorOptions {
  catalog?: SkillCatalog | undefined;
  voices?: readonly string[] | undefined;
  warnings?: readonly ValidationDiagnostic[] | undefined;
}

/**
 * Formats parser errors in Vietnamese for the "Copy errors" workflow (Section 9.3).
 * Optionally includes valid catalog IDs for any category that had errors so an
 * external AI chat (ChatGPT / Claude / Gemini web, no API key) converges within <= 2 rounds.
 */
export function formatErrorsForAuthor(
  diagnostics: ValidationDiagnostic[],
  opts: FormatErrorsForAuthorOptions = {},
): string {
  const onlyErrors = diagnostics.filter((d) => d.severity === "error");
  if (onlyErrors.length === 0) {
    return "Không có lỗi nào trong file video.md.";
  }

  const lines: string[] = [
    `File video.md có ${onlyErrors.length} lỗi cần sửa. Hãy giữ nguyên nội dung kịch bản hợp lệ và chỉ trả về lại toàn bộ file video.md đã sửa (không kèm lời giải thích):`,
    "",
  ];
  for (const err of onlyErrors) {
    const badPart = err.badValue ? ` (giá trị sai: "${err.badValue}")` : "";
    const suggestPart = err.suggestion ? ` -> gợi ý gần nhất: "${err.suggestion}"` : "";
    lines.push(`- Dòng ${err.line} [${err.code}]: ${err.message}${badPart}${suggestPart}`);
  }

  const codes = new Set(onlyErrors.map((e) => e.code));
  const hints: string[] = [];
  if (opts.catalog) {
    if (codes.has("UNKNOWN_SCENE_ID") || codes.has("MISSING_INITIAL_SCENE")) {
      hints.push(`- scene hợp lệ: ${Object.keys(opts.catalog.scenes).join(", ")}`);
    }
    if (
      codes.has("UNKNOWN_CAMERA_ID") ||
      codes.has("MISSING_INITIAL_CAMERA") ||
      codes.has("DISALLOWED_CAMERA_ANGLE")
    ) {
      hints.push(`- camera hợp lệ: ${Object.keys(opts.catalog.cameras).join(", ")}`);
    }
    if (codes.has("UNKNOWN_SLOT_ID")) {
      hints.push(`- slot hợp lệ: ${Object.keys(opts.catalog.slots).join(", ")}`);
    }
    if (codes.has("UNKNOWN_ACTOR_ID") || codes.has("UNKNOWN_TARGET_ACTOR")) {
      hints.push(`- actor hợp lệ: ${Object.keys(opts.catalog.actors).join(", ")}`);
    }
    if (codes.has("UNKNOWN_ACTION_ID")) {
      hints.push(`- action hợp lệ: ${Object.keys(opts.catalog.actions).join(", ")}`);
    }
    if (codes.has("UNKNOWN_EMOTION_ID")) {
      hints.push(`- emotion hợp lệ: ${Object.keys(opts.catalog.emotions).join(", ")}`);
    }
    if (codes.has("UNKNOWN_SFX_ID")) {
      hints.push(`- sfx hợp lệ: ${Object.keys(opts.catalog.sfx).join(", ")}`);
    }
  }
  if (codes.has("SPEAKER_MISSING_VOICE") && opts.voices && opts.voices.length > 0) {
    hints.push(`- speaker/voices hợp lệ: ${opts.voices.join(", ")}`);
  }
  if (codes.has("UNKNOWN_FRONT_MATTER_KEY")) {
    hints.push(`- khóa front matter hợp lệ: ${FRONT_MATTER_ALLOWED_KEYS.join(", ")}`);
  }
  if (codes.has("UNKNOWN_SHOT_KEY")) {
    hints.push(`- khóa cảnh hợp lệ: ${SHOT_DIRECTIVE_KEYS.join(", ")}`);
  }
  if (codes.has("MULTIWORD_OVERRIDE_DISPLAY")) {
    hints.push("- quy tắc [hiển-thị|cách đọc]: vế trái chỉ được là MỘT từ không có khoảng trắng");
  }
  if (codes.has("FORBIDDEN_DURATION_WITH_DIALOGUE") || codes.has("MISSING_DURATION_WITHOUT_DIALOGUE")) {
    hints.push("- quy tắc duration: cảnh CÓ lời thoại cấm dùng duration; cảnh KHÔNG có lời thoại bắt buộc dùng duration: <giây>");
  }

  if (hints.length > 0) {
    lines.push("");
    lines.push("Danh mục hợp lệ & quy tắc liên quan:");
    lines.push(...hints);
  }

  return lines.join("\n");
}
