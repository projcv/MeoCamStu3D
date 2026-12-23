import path from "node:path";
import {
  formatErrorsForAuthor,
  loadChannels,
  loadSkills,
  parseVideoMarkdown,
  type LoadedChannel,
  type LoadedSkillEnabled,
} from "@meocam/parser";
import type { ValidationDiagnostic } from "@meocam/schema";
import { computeCatalogHash, computeIdeaCacheKey, LlmDiskCache } from "./cache.ts";
import { getGeminiEnvStatus } from "./env-loader.ts";
import { GeminiLlmProvider } from "./gemini-provider.ts";
import {
  GENERATED_VIDEO_DRAFT_JSON_SCHEMA,
  GeneratedVideoDraftSchema,
  LlmError,
  type GenerateIdeaResult,
  type GeneratedVideoDraft,
  type GenerationAttemptLog,
  type LlmProvider,
} from "./types.ts";

export interface GenerateIdeaOptions {
  idea: string;
  workspaceRoot: string;
  skillId?: string | undefined;
  channelId?: string | undefined;
  model?: string | undefined;
  maxRepairs?: number | undefined;
  useCache?: boolean | undefined;
  cacheDir?: string | undefined;
  provider?: LlmProvider | undefined;
  signal?: AbortSignal | undefined;
  onLog?: ((message: string) => void) | undefined;
}

function sanitizeInlineText(text: string): string {
  return text.replace(/\r?\n+/g, " ").replace(/\s+/g, " ").trim();
}

function escapeYamlScalar(value: string): string {
  const clean = sanitizeInlineText(value);
  if (/[:#[\]{}&*!|>'"%@`,-]/.test(clean) || /^\s|\s$/.test(clean)) {
    return `"${clean.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  }
  return clean;
}

/**
 * Deterministically converts a structured JSON draft into canonical `video.md`,
 * which is then validated through the single-source-of-truth `parseVideoMarkdown()`.
 */
export function renderDraftToVideoMarkdown(
  draft: GeneratedVideoDraft,
  opts: {
    skillId: string;
    skillVersion: string;
    channelId: string;
    voices?: Record<string, string> | undefined;
  },
): string {
  const lines: string[] = [];
  lines.push("---");
  lines.push(`title: ${escapeYamlScalar(draft.title)}`);
  lines.push(`skill: ${opts.skillId}`);
  lines.push(`skillVersion: ${opts.skillVersion}`);
  lines.push(`channel: ${opts.channelId}`);
  if (opts.voices && Object.keys(opts.voices).length > 0) {
    lines.push("voices:");
    for (const [speaker, voiceId] of Object.entries(opts.voices)) {
      lines.push(`  ${speaker}: ${voiceId}`);
    }
  }
  lines.push("---");
  lines.push("");

  for (const shot of draft.shots) {
    lines.push(`## ${sanitizeInlineText(shot.title)}`);
    lines.push(`scene: ${sanitizeInlineText(shot.scene)}`);
    lines.push(`camera: ${sanitizeInlineText(shot.camera)}`);
    const dialogueLines = shot.dialogue ?? [];
    if (dialogueLines.length === 0) {
      const dur = typeof shot.durationSec === "number" && shot.durationSec > 0 ? shot.durationSec : 2;
      lines.push(`duration: ${Number(dur.toFixed(1))}`);
    }
    for (const a of shot.actors) {
      lines.push(
        `actor: ${sanitizeInlineText(a.id)} | ${sanitizeInlineText(a.slot)} | ` +
          `${sanitizeInlineText(a.action)} | ${sanitizeInlineText(a.emotion)}`,
      );
    }
    if (dialogueLines.length > 0) {
      lines.push("");
      for (const dl of dialogueLines) {
        lines.push(`> ${sanitizeInlineText(dl.speaker)}: ${sanitizeInlineText(dl.text)}`);
      }
    }
    lines.push("");
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

function extractJsonObjectText(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```$/i);
  if (fenced?.[1]) {
    return fenced[1].trim();
  }
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

function buildSystemInstruction(skill: LoadedSkillEnabled, channel: LoadedChannel): string {
  const c = skill.catalog;
  const voiceKeys = Object.keys(channel.config.voices);
  const charLines = Object.values(channel.characters)
    .map((ch) => `- ${ch.id} (${ch.displayName}): ${ch.role} — ${ch.description}`)
    .join("\n");

  return [
    "You are the Vietnamese scriptwriter and shot director for Méo Cam Studio.",
    "Return ONLY valid JSON matching the requested schema (no markdown fences, no commentary).",
    "",
    `Channel: ${channel.config.name} (${channel.id}), language: ${channel.config.language}, aspect: ${channel.config.aspect}, target length: ${channel.config.duration.min}-${channel.config.duration.max} seconds.`,
    `Skill: ${skill.manifest.name} (${skill.id} v${skill.manifest.version}).`,
    "",
    "Channel characters:",
    charLines || "- meo (Méo Cam)",
    "",
    "STRICT CATALOG IDs (use ONLY these exact IDs; inventing any ID fails validation):",
    `- scenes: ${Object.keys(c.scenes).join(", ")}`,
    `- cameras: ${Object.keys(c.cameras).join(", ")}`,
    `- slots: ${Object.keys(c.slots).join(", ")}`,
    `- actors: ${Object.keys(c.actors).join(", ")}`,
    `- actions: ${Object.keys(c.actions).join(", ")}`,
    `- emotions: ${Object.keys(c.emotions).join(", ")}`,
    `- sfx (optional inline {sfx:id}): ${Object.keys(c.sfx).join(", ")}`,
    `- speakers (for dialogue.speaker): ${voiceKeys.join(", ")}`,
    "",
    "Creative & Validation Rules (Section 9.4):",
    "- Write lively, natural Vietnamese with full, accurate diacritics (UTF-8 NFC).",
    "- Create 5 to 7 shots totalling ~25-38 seconds (about 80-120 spoken words, ~3.3 words/sec).",
    "- Keep each shot 2-5 seconds (1 to 2 short spoken lines per shot).",
    "- ALWAYS vary camera framing between adjacent shots (e.g. wide -> closeup -> medium).",
    "- Never put two actors in the same slot within one shot.",
    "- Every spoken shot must have non-empty dialogue; omit durationSec on spoken shots. Only set durationSec on a silent shot with dialogue: [].",
    "- If writing numbers, units, or abbreviations, use [display|spoken] override where the LEFT display token has NO spaces (e.g. [30%|ba mươi phần trăm], [7h|bảy giờ], [15|mười lăm] phút).",
    "- Optional inline tags in dialogue.text must use exact catalog IDs: {sfx:id}, {emotion:id}, {action:id}.",
    "- Do NOT invent statistics or use copyrighted characters/scripts/music.",
    skill.promptDoc ? `\nSkill style guidance:\n${skill.promptDoc.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function buildInitialUserPrompt(idea: string, skill: LoadedSkillEnabled, channel: LoadedChannel): string {
  return [
    `Ý tưởng video: "${idea.trim()}"`,
    `Hãy viết kịch bản phân cảnh hoàn chỉnh cho kênh ${channel.config.name} dùng skill ${skill.id}.`,
    "Trả về đúng JSON theo schema đã khai báo.",
  ].join("\n");
}

function buildRepairUserPrompt(
  idea: string,
  previousRaw: string,
  errorReport: string,
  round: number,
): string {
  return [
    `Sửa lỗi vòng ${round} cho ý tưởng: "${idea.trim()}"`,
    "",
    "Phản hồi JSON trước đó có lỗi kiểm định sau (bắt buộc sửa HẾT mọi lỗi, chỉ dùng ID có trong danh mục):",
    errorReport,
    "",
    "JSON trước đó:",
    previousRaw.slice(0, 6000),
    "",
    "Hãy trả về lại toàn bộ JSON đã sửa hoàn chỉnh theo đúng schema.",
  ].join("\n");
}

export async function generateVideoFromIdea(opts: GenerateIdeaOptions): Promise<GenerateIdeaResult> {
  const idea = opts.idea.trim().normalize("NFC");
  if (!idea) {
    throw new LlmError({
      code: "INVALID_JSON",
      statusCode: 400,
      retryable: false,
      message: "Ý tưởng video không được để trống.",
      hint: "Nhập một câu mô tả ngắn ý tưởng video tiếng Việt.",
    });
  }
  if (idea.length > 1000) {
    throw new LlmError({
      code: "INVALID_JSON",
      statusCode: 400,
      retryable: false,
      message: "Ý tưởng video quá dài (tối đa 1000 ký tự).",
      hint: "Rút gọn ý tưởng thành 1–3 câu ngắn gọn.",
    });
  }

  const workspaceRoot = path.resolve(opts.workspaceRoot);
  const skills = loadSkills(path.join(workspaceRoot, "skills"));
  const channels = loadChannels(path.join(workspaceRoot, "channels"));

  const skillId = opts.skillId?.trim() || "cartoon-3d";
  const channelId = opts.channelId?.trim() || "meo-cam";

  const skill = skills[skillId];
  if (!skill || !skill.enabled) {
    throw new LlmError({
      code: "INVALID_JSON",
      statusCode: 404,
      retryable: false,
      message: `Skill '${skillId}' không tồn tại hoặc đang bị tắt.`,
    });
  }

  const channel = channels[channelId];
  if (!channel) {
    throw new LlmError({
      code: "INVALID_JSON",
      statusCode: 404,
      retryable: false,
      message: `Kênh '${channelId}' không tồn tại.`,
    });
  }

  const envStatus = getGeminiEnvStatus();
  const model = opts.model?.trim() || envStatus.modelMain;
  const maxRepairs = Math.max(0, Math.min(2, opts.maxRepairs ?? 2));
  const useCache = opts.useCache ?? true;
  const cacheDir = opts.cacheDir ?? path.join(workspaceRoot, ".cache", "llm");
  const cache = new LlmDiskCache(cacheDir);
  const catalogHash = computeCatalogHash({
    catalog: skill.catalog,
    voices: Object.keys(channel.config.voices),
  });
  const cacheKey = computeIdeaCacheKey({
    model,
    skillId,
    skillVersion: skill.manifest.version,
    channelId,
    catalogHash,
    idea,
  });

  // 1. Content-addressed disk cache check (Section 13)
  if (useCache) {
    const cachedEntry = cache.read(cacheKey);
    if (cachedEntry) {
      const revalidated = parseVideoMarkdown(cachedEntry.sourceMd, { skills, channels });
      if (revalidated.ok && revalidated.bundle) {
        opts.onLog?.(`[llm] Cache hit (${cacheKey.slice(0, 10)}) for "${idea.slice(0, 48)}"`);
        return {
          ok: true,
          model: cachedEntry.model,
          skillId,
          channelId,
          sourceMd: cachedEntry.sourceMd,
          bundle: revalidated.bundle,
          errors: [],
          warnings: revalidated.warnings,
          stats: revalidated.stats,
          copyErrorsText: "",
          roundsUsed: cachedEntry.roundsUsed,
          repairsUsed: cachedEntry.repairsUsed,
          cached: true,
          attempts: [],
        };
      }
    }
  }

  const provider = opts.provider ?? new GeminiLlmProvider();
  const systemInstruction = buildSystemInstruction(skill, channel);
  const voiceIds = Object.keys(channel.config.voices);

  let userPrompt = buildInitialUserPrompt(idea, skill, channel);
  let lastSourceMd = "";
  let lastErrors: ValidationDiagnostic[] = [];
  let lastWarnings: ValidationDiagnostic[] = [];
  let lastStats: GenerateIdeaResult["stats"] = null;
  let lastCopyErrors = "";
  const attempts: GenerationAttemptLog[] = [];

  for (let round = 0; round <= maxRepairs; round += 1) {
    opts.onLog?.(
      round === 0
        ? `[llm] Generating project with ${provider.name}/${model}...`
        : `[llm] Repair round ${round}/${maxRepairs} with ${provider.name}/${model}...`,
    );

    const resp = await provider.generateJson({
      model,
      systemInstruction,
      userPrompt,
      schema: GENERATED_VIDEO_DRAFT_JSON_SCHEMA,
      signal: opts.signal,
    });

    const jsonText = extractJsonObjectText(resp.rawText);
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(jsonText);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastErrors = [
        {
          severity: "error",
          line: 1,
          code: "INVALID_JSON",
          message: `Phản hồi không phải JSON hợp lệ: ${msg}`,
        },
      ];
      lastCopyErrors = `JSON parse error: ${msg}. Return strictly valid JSON matching the schema.`;
      attempts.push({
        round,
        valid: false,
        errorCount: 1,
        warningCount: 0,
        retryCount: resp.retryCount,
        errorSummary: lastCopyErrors,
      });
      userPrompt = buildRepairUserPrompt(idea, resp.rawText, lastCopyErrors, round + 1);
      continue;
    }

    const zodRes = GeneratedVideoDraftSchema.safeParse(parsedJson);
    if (!zodRes.success) {
      const issueLines = zodRes.error.issues.map(
        (iss) => `- ${iss.path.join(".") || "root"}: ${iss.message}`,
      );
      lastErrors = zodRes.error.issues.map((iss) => ({
        severity: "error",
        line: 1,
        code: "INVALID_DRAFT_SCHEMA",
        message: `${iss.path.join(".") || "root"}: ${iss.message}`,
      }));
      lastCopyErrors = `Schema validation errors:\n${issueLines.join("\n")}`;
      attempts.push({
        round,
        valid: false,
        errorCount: lastErrors.length,
        warningCount: 0,
        retryCount: resp.retryCount,
        errorSummary: issueLines[0],
      });
      userPrompt = buildRepairUserPrompt(idea, jsonText, lastCopyErrors, round + 1);
      continue;
    }

    const sourceMd = renderDraftToVideoMarkdown(zodRes.data, {
      skillId,
      skillVersion: skill.manifest.version,
      channelId,
      voices: channel.config.voices,
    });
    lastSourceMd = sourceMd;

    const validated = parseVideoMarkdown(sourceMd, { skills, channels });
    lastErrors = validated.errors;
    lastWarnings = validated.warnings;
    lastStats = validated.stats;
    lastCopyErrors = formatErrorsForAuthor(validated.errors, {
      catalog: skill.catalog,
      voices: voiceIds,
      warnings: validated.warnings,
    });

    if (validated.ok && validated.bundle) {
      attempts.push({
        round,
        valid: true,
        errorCount: 0,
        warningCount: validated.warnings.length,
        retryCount: resp.retryCount,
      });

      if (useCache) {
        cache.write({
          version: 1,
          key: cacheKey,
          createdAt: new Date().toISOString(),
          model: resp.model,
          skillId,
          skillVersion: skill.manifest.version,
          channelId,
          idea,
          sourceMd,
          roundsUsed: round + 1,
          repairsUsed: round,
        });
      }

      return {
        ok: true,
        model: resp.model,
        skillId,
        channelId,
        sourceMd,
        bundle: validated.bundle,
        errors: [],
        warnings: validated.warnings,
        stats: validated.stats,
        copyErrorsText: "",
        roundsUsed: round + 1,
        repairsUsed: round,
        cached: false,
        attempts,
      };
    }

    attempts.push({
      round,
      valid: false,
      errorCount: validated.errors.length,
      warningCount: validated.warnings.length,
      retryCount: resp.retryCount,
      errorSummary: validated.errors[0]?.message,
    });

    userPrompt = buildRepairUserPrompt(idea, jsonText, lastCopyErrors, round + 1);
  }

  return {
    ok: false,
    model,
    skillId,
    channelId,
    sourceMd: lastSourceMd,
    bundle: null,
    errors: lastErrors,
    warnings: lastWarnings,
    stats: lastStats,
    copyErrorsText: lastCopyErrors,
    roundsUsed: attempts.length,
    repairsUsed: Math.max(0, attempts.length - 1),
    cached: false,
    attempts,
  };
}
