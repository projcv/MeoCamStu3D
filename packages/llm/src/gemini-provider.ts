import { GoogleGenAI } from "@google/genai";
import { sanitizeSecretsFromText } from "./env-loader.ts";
import { LlmError, type LlmJsonRequest, type LlmJsonResponse, type LlmProvider } from "./types.ts";

export interface GeminiInteractionPayload {
  model: string;
  input: string;
  system_instruction: string;
  store: boolean;
  response_format: {
    type: "text";
    mime_type: "application/json";
    schema?: Record<string, unknown> | undefined;
  };
}

export interface GeminiInteractionsClient {
  interactions: {
    create(payload: GeminiInteractionPayload): Promise<{ output_text?: string | undefined }>;
  };
}

export interface GeminiProviderOptions {
  apiKey?: string | undefined;
  retryDelaysMs?: number[] | undefined;
  sleep?: ((ms: number, signal?: AbortSignal) => Promise<void>) | undefined;
  clientFactory?: ((apiKey: string) => GeminiInteractionsClient) | undefined;
}

const DEFAULT_RETRY_DELAYS_MS = [800, 1800, 4000];

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("Request aborted"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error("Request aborted"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function extractStatusCode(err: unknown): number | undefined {
  if (!err || typeof err !== "object") return undefined;
  const rec = err as Record<string, unknown>;
  if (typeof rec["status"] === "number") return rec["status"];
  if (typeof rec["statusCode"] === "number") return rec["statusCode"];
  if (typeof rec["code"] === "number") return rec["code"];
  const msg = typeof rec["message"] === "string" ? rec["message"] : "";
  const match = msg.match(/\b(400|401|403|404|429|500|502|503|504)\b/);
  if (match?.[1]) return Number.parseInt(match[1], 10);
  return undefined;
}

function classifyGeminiError(err: unknown, model: string, apiKey: string): LlmError {
  if (err instanceof LlmError) return err;

  const rawMessage = err instanceof Error ? err.message : String(err);
  const safeMsg = sanitizeSecretsFromText(rawMessage, apiKey);
  const upper = safeMsg.toUpperCase();
  const status = extractStatusCode(err);

  if (
    status === 429 ||
    upper.includes("RESOURCE_EXHAUSTED") ||
    upper.includes("RATE LIMIT") ||
    upper.includes("QUOTA")
  ) {
    return new LlmError({
      code: "RATE_LIMITED",
      statusCode: 429,
      retryable: true,
      message: `Gemini báo giới hạn quota (429 RESOURCE_EXHAUSTED) với model '${model}'.`,
      hint: "Đợi vài chục giây rồi thử lại, giảm số lần gọi nhờ cache, hoặc chọn khóa API có hạn mức cao hơn trong Settings > Secrets (hoặc kiểm tra quota trong AI Studio).",
    });
  }

  if (
    status === 401 ||
    status === 403 ||
    upper.includes("PERMISSION_DENIED") ||
    upper.includes("API_KEY_INVALID") ||
    upper.includes("INVALID API KEY")
  ) {
    return new LlmError({
      code: "INVALID_KEY",
      statusCode: status ?? 403,
      retryable: false,
      message: "Khóa GEMINI_API_KEY không hợp lệ hoặc không có quyền gọi model này.",
      hint: "Kiểm tra lại GEMINI_API_KEY trong file .env (trên Windows) hoặc mục Settings > Secrets.",
    });
  }

  if (status === 404 || upper.includes("NOT_FOUND") || upper.includes("NOT FOUND")) {
    return new LlmError({
      code: "MODEL_NOT_FOUND",
      statusCode: 404,
      retryable: false,
      message: `Không tìm thấy model Gemini '${model}' (404 NOT_FOUND).`,
      hint: "Kiểm tra lại biến GEMINI_MODEL_MAIN trong .env (mặc định khuyến nghị: gemini-helium).",
    });
  }

  const isTransient =
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    upper.includes("ECONNRESET") ||
    upper.includes("ETIMEDOUT") ||
    upper.includes("FETCH FAILED") ||
    upper.includes("NETWORK");

  return new LlmError({
    code: "UPSTREAM_ERROR",
    statusCode: status ?? 502,
    retryable: isTransient,
    message: `Lỗi gọi Gemini API (${model}): ${safeMsg}`,
    hint: "Kiểm tra kết nối mạng và cấu hình GEMINI_MODEL_MAIN / GEMINI_API_KEY.",
  });
}

export class GeminiLlmProvider implements LlmProvider {
  readonly name = "gemini";
  private readonly explicitApiKey?: string | undefined;
  private readonly retryDelaysMs: number[];
  private readonly sleepFn: (ms: number, signal?: AbortSignal) => Promise<void>;
  private readonly clientFactory: (apiKey: string) => GeminiInteractionsClient;

  constructor(opts: GeminiProviderOptions = {}) {
    this.explicitApiKey = opts.apiKey;
    this.retryDelaysMs = opts.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
    this.sleepFn = opts.sleep ?? defaultSleep;
    this.clientFactory =
      opts.clientFactory ??
      ((apiKey: string) =>
        new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { "User-Agent": "aistudio-build" } },
        }) as unknown as GeminiInteractionsClient);
  }

  private resolveApiKey(): string {
    const key = (this.explicitApiKey ?? process.env["GEMINI_API_KEY"] ?? "").trim();
    if (!key) {
      throw new LlmError({
        code: "MISSING_API_KEY",
        statusCode: 503,
        retryable: false,
        message: "Chưa cấu hình GEMINI_API_KEY trên máy chủ.",
        hint: "Đặt GEMINI_API_KEY trong file .env (trên Windows) hoặc Settings > Secrets. Lưu ý: chế độ sao chép hướng dẫn vẫn hoạt động 100% không cần API key.",
      });
    }
    return key;
  }

  async generateJson(req: LlmJsonRequest): Promise<LlmJsonResponse> {
    const apiKey = this.resolveApiKey();
    const client = this.clientFactory(apiKey);

    const payload: GeminiInteractionPayload = {
      model: req.model,
      input: req.userPrompt,
      system_instruction: req.systemInstruction,
      store: false,
      response_format: req.schema
        ? {
            type: "text",
            mime_type: "application/json",
            schema: req.schema,
          }
        : {
            type: "text",
            mime_type: "application/json",
          },
    };

    let lastError: LlmError | null = null;
    const maxAttempts = this.retryDelaysMs.length + 1;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (req.signal?.aborted) {
        throw new LlmError({
          code: "UPSTREAM_ERROR",
          statusCode: 499,
          retryable: false,
          message: "Yêu cầu gọi Gemini đã bị hủy.",
        });
      }

      try {
        const interaction = await client.interactions.create(payload);
        const rawText = interaction.output_text?.trim() ?? "";
        if (!rawText) {
          throw new LlmError({
            code: "INVALID_JSON",
            statusCode: 502,
            retryable: false,
            message: "Gemini trả về phản hồi rỗng (không có output_text).",
            hint: "Thử lại với ý tưởng rõ hơn hoặc kiểm tra GEMINI_MODEL_MAIN.",
          });
        }
        return {
          rawText,
          model: req.model,
          retryCount: attempt,
        };
      } catch (err) {
        const classified = classifyGeminiError(err, req.model, apiKey);
        lastError = classified;

        const delayMs = this.retryDelaysMs[attempt];
        if (!classified.retryable || delayMs === undefined) {
          throw classified;
        }
        await this.sleepFn(delayMs, req.signal);
      }
    }

    throw (
      lastError ??
      new LlmError({
        code: "UPSTREAM_ERROR",
        statusCode: 502,
        retryable: false,
        message: "Không thể nhận phản hồi từ Gemini API.",
      })
    );
  }
}
