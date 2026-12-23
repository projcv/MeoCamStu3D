import { z } from "zod";
import type { ParseStats } from "@meocam/parser";
import type { ParsedProjectBundle, ValidationDiagnostic } from "@meocam/schema";

export const DEFAULT_GEMINI_MODEL_MAIN = "gemini-helium";
export const DEFAULT_GEMINI_MODEL_FAST = "gemini-3.5-flash-lite";

export type LlmErrorCode =
  | "MISSING_API_KEY"
  | "INVALID_KEY"
  | "RATE_LIMITED"
  | "MODEL_NOT_FOUND"
  | "INVALID_JSON"
  | "UPSTREAM_ERROR";

export class LlmError extends Error {
  readonly code: LlmErrorCode;
  readonly statusCode: number;
  readonly retryable: boolean;
  readonly hint: string;

  constructor(opts: {
    code: LlmErrorCode;
    message: string;
    statusCode?: number | undefined;
    retryable?: boolean | undefined;
    hint?: string | undefined;
  }) {
    super(opts.message);
    this.name = "LlmError";
    this.code = opts.code;
    this.statusCode = opts.statusCode ?? 500;
    this.retryable = opts.retryable ?? false;
    this.hint = opts.hint ?? "";
  }
}

export interface LlmJsonRequest {
  model: string;
  systemInstruction: string;
  userPrompt: string;
  schema?: Record<string, unknown> | undefined;
  signal?: AbortSignal | undefined;
}

export interface LlmJsonResponse {
  rawText: string;
  model: string;
  retryCount: number;
}

/**
 * Replaceable LLM provider contract (Section 2 & Section 15).
 * Tests inject a deterministic fake provider; production uses GeminiLlmProvider.
 */
export interface LlmProvider {
  readonly name: string;
  generateJson(req: LlmJsonRequest): Promise<LlmJsonResponse>;
}

export const GeneratedActorSchema = z.object({
  id: z.string().min(1),
  slot: z.string().min(1),
  action: z.string().min(1),
  emotion: z.string().min(1),
});

export const GeneratedDialogueLineSchema = z.object({
  speaker: z.string().min(1),
  text: z.string().min(1),
});

export const GeneratedShotSchema = z.object({
  title: z.string().min(1),
  scene: z.string().min(1),
  camera: z.string().min(1),
  durationSec: z.number().positive().max(20).optional(),
  actors: z.array(GeneratedActorSchema).default([]),
  dialogue: z.array(GeneratedDialogueLineSchema).default([]),
});

export const GeneratedVideoDraftSchema = z.object({
  title: z.string().min(1),
  shots: z.array(GeneratedShotSchema).min(1),
});

export type GeneratedVideoDraft = z.infer<typeof GeneratedVideoDraftSchema>;

/**
 * Standard lowercase JSON Schema passed to Gemini Interactions API `response_format`.
 */
export const GENERATED_VIDEO_DRAFT_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    title: {
      type: "string",
      description: "Vietnamese video title, concise and catchy (4-12 words).",
    },
    shots: {
      type: "array",
      minItems: 5,
      description: "Ordered list of 5 to 8 vertical 9:16 shots totalling ~25-40 seconds.",
      items: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: "Short shot title in Vietnamese (2-6 words).",
          },
          scene: {
            type: "string",
            description: "Exact scene ID from the skill catalog.",
          },
          camera: {
            type: "string",
            description: "Exact camera ID from the skill catalog. Vary between adjacent shots.",
          },
          durationSec: {
            type: "number",
            description: "Only set for silent shots with an empty dialogue array (1.0 to 4.0 seconds).",
          },
          actors: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string", description: "Exact actor ID from catalog." },
                slot: { type: "string", description: "Exact slot ID from catalog." },
                action: { type: "string", description: "Exact action ID from catalog." },
                emotion: { type: "string", description: "Exact emotion ID from catalog." },
              },
              required: ["id", "slot", "action", "emotion"],
            },
          },
          dialogue: {
            type: "array",
            description: "1 to 2 natural Vietnamese dialogue lines per spoken shot.",
            items: {
              type: "object",
              properties: {
                speaker: {
                  type: "string",
                  description: "Exact voice/speaker ID from channel voices (e.g. meo, ban, narrator).",
                },
                text: {
                  type: "string",
                  description:
                    "Vietnamese spoken line. May include [display|spoken] overrides and optional {sfx:id}, {emotion:id}, or {action:id} inline tags using exact catalog IDs.",
                },
              },
              required: ["speaker", "text"],
            },
          },
        },
        required: ["title", "scene", "camera", "actors", "dialogue"],
      },
    },
  },
  required: ["title", "shots"],
};

export interface GenerationAttemptLog {
  round: number;
  valid: boolean;
  errorCount: number;
  warningCount: number;
  retryCount: number;
  errorSummary?: string | undefined;
}

export interface GenerateIdeaResult {
  ok: boolean;
  model: string;
  skillId: string;
  channelId: string;
  sourceMd: string;
  bundle: ParsedProjectBundle | null;
  errors: ValidationDiagnostic[];
  warnings: ValidationDiagnostic[];
  stats: ParseStats | null;
  copyErrorsText: string;
  roundsUsed: number;
  repairsUsed: number;
  cached: boolean;
  attempts: GenerationAttemptLog[];
}
