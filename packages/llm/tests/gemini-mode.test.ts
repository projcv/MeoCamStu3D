import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_GEMINI_MODEL_MAIN,
  GeminiLlmProvider,
  generateVideoFromIdea,
  LlmError,
  loadDotEnvIfPresent,
  sanitizeSecretsFromText,
  type GeminiInteractionPayload,
  type LlmJsonRequest,
  type LlmProvider,
} from "../src/index.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(__dirname, "../../..");

const tempDirs: string[] = [];
function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

function buildValidDraft(skillId: "cartoon-3d" | "stickman", title: string, topicLine: string) {
  const sceneA = skillId === "stickman" ? "whiteboard" : "bedroom";
  const sceneB = "street";
  const actThink = skillId === "stickman" ? "think" : "idle";
  const actPoint = skillId === "stickman" ? "point" : "talk";
  const actCelebrate = skillId === "stickman" ? "celebrate" : "jump";
  const sfxChime = skillId === "stickman" ? "ding" : "whoosh";

  return {
    title,
    shots: [
      {
        title: "Mở đầu gây tò mò",
        scene: sceneA,
        camera: "wide",
        actors: [
          { id: "meo", slot: "left", action: "wave", emotion: "happy" },
          { id: "ban", slot: "right", action: actThink, emotion: "thinking" },
        ],
        dialogue: [
          { speaker: "meo", text: `${topicLine} {sfx:pop}` },
        ],
      },
      {
        title: "Bạn Nhỏ thắc mắc",
        scene: sceneA,
        camera: "closeup",
        actors: [
          { id: "ban", slot: "center", action: actThink, emotion: "surprised" },
        ],
        dialogue: [
          { speaker: "ban", text: "Ủa thật không đó Méo Cam? Nghe lạ ghê luôn!" },
        ],
      },
      {
        title: "Méo Cam giải thích",
        scene: sceneB,
        camera: "medium",
        actors: [
          { id: "meo", slot: "left", action: actPoint, emotion: "calm" },
          { id: "ban", slot: "right", action: "idle", emotion: "calm" },
        ],
        dialogue: [
          { speaker: "meo", text: `Bí mật nằm ở thói quen [15|mười lăm] phút mỗi ngày đó! {sfx:${sfxChime}}` },
        ],
      },
      {
        title: "Kết bài vui vẻ",
        scene: sceneB,
        camera: "wide",
        actors: [
          { id: "meo", slot: "left", action: actCelebrate, emotion: "happy" },
          { id: "ban", slot: "right", action: "wave", emotion: "happy" },
        ],
        dialogue: [
          { speaker: "ban", text: "Hiểu rồi! Hẹn gặp lại các bạn ở tập sau nhé!" },
        ],
      },
    ],
  };
}

describe("M7 Optional Gemini Mode (packages/llm)", () => {
  it("converges 5 diverse Vietnamese ideas into valid projects within <= 2 repairs", async () => {
    const cacheDir = makeTempDir("meocam-m7-cache-");
    const cases: Array<{
      idea: string;
      skillId: "cartoon-3d" | "stickman";
      failRounds: number;
      title: string;
    }> = [
      {
        idea: "Vì sao mèo hay ngủ ngày rồi chạy rầm rầm lúc nửa đêm?",
        skillId: "cartoon-3d",
        failRounds: 0,
        title: "Bí mật mèo chạy nửa đêm",
      },
      {
        idea: "3 mẹo uống nước đúng giờ giúp học bài tỉnh táo",
        skillId: "stickman",
        failRounds: 1, // Round 0 returns bad scene/camera -> repaired in round 1
        title: "Ba mẹo uống nước tỉnh táo",
      },
      {
        idea: "Vì sao bầu trời màu xanh còn hoàng hôn màu cam?",
        skillId: "stickman",
        failRounds: 2, // Round 0 invalid JSON, Round 1 bad actor slot -> repaired in round 2
        title: "Bầu trời xanh và hoàng hôn cam",
      },
      {
        idea: "Méo Cam đặt báo thức 6 giờ sáng nhưng ngủ nướng",
        skillId: "cartoon-3d",
        failRounds: 1, // Round 0 duplicate actor slot -> repaired in round 1
        title: "Báo thức sáu giờ sáng của Méo Cam",
      },
      {
        idea: "Tại sao ăn sáng đầy đủ giúp não nhớ bài nhanh hơn?",
        skillId: "stickman",
        failRounds: 0,
        title: "Bữa sáng siêu năng lượng",
      },
    ];

    for (const c of cases) {
      let calls = 0;
      const promptsSeen: string[] = [];
      const fakeProvider: LlmProvider = {
        name: "fake-gemini",
        async generateJson(req: LlmJsonRequest) {
          promptsSeen.push(req.userPrompt);
          const round = calls;
          calls += 1;

          if (round < c.failRounds) {
            if (c.failRounds === 2 && round === 0) {
              return { rawText: "{not-valid-json", model: req.model, retryCount: 0 };
            }
            const broken = buildValidDraft(c.skillId, c.title, c.idea);
            if (round === 0) {
              broken.shots[0]!.scene = "invalid_hallucinated_scene";
              broken.shots[0]!.camera = "drone_orbit";
            } else {
              // Blocking unknown slot id on round 1 -> must be repaired on round 2
              broken.shots[0]!.actors[1]!.slot = "ceiling_invalid";
            }
            return { rawText: JSON.stringify(broken), model: req.model, retryCount: 0 };
          }

          return {
            rawText: JSON.stringify(buildValidDraft(c.skillId, c.title, c.idea)),
            model: req.model,
            retryCount: 0,
          };
        },
      };

      const res = await generateVideoFromIdea({
        idea: c.idea,
        workspaceRoot: WORKSPACE_ROOT,
        skillId: c.skillId,
        channelId: "meo-cam",
        model: DEFAULT_GEMINI_MODEL_MAIN,
        maxRepairs: 2,
        cacheDir,
        provider: fakeProvider,
      });

      expect(res.ok, `Idea failed: ${c.idea} -> ${res.copyErrorsText}`).toBe(true);
      expect(res.bundle).not.toBeNull();
      expect(res.errors).toEqual([]);
      expect(res.repairsUsed).toBe(c.failRounds);
      expect(res.repairsUsed).toBeLessThanOrEqual(2);
      expect(res.cached).toBe(false);
      expect(res.bundle?.project.skillId).toBe(c.skillId);
      expect(res.bundle?.shots.shots.length).toBeGreaterThanOrEqual(4);
      if (c.failRounds > 0) {
        expect(promptsSeen[1]).toContain("Sửa lỗi vòng 1");
      }
    }
  });

  it("fails cleanly after 2 failed repair rounds without ever fabricating a fake project", async () => {
    const cacheDir = makeTempDir("meocam-m7-fail-");
    let calls = 0;
    const alwaysBrokenProvider: LlmProvider = {
      name: "broken-gemini",
      async generateJson(req) {
        calls += 1;
        const broken = buildValidDraft("cartoon-3d", "Kịch bản lỗi", "Thử nghiệm");
        broken.shots[0]!.scene = "spaceship_bridge";
        return { rawText: JSON.stringify(broken), model: req.model, retryCount: 0 };
      },
    };

    const res = await generateVideoFromIdea({
      idea: "Thử nghiệm vượt quá 2 vòng sửa lỗi",
      workspaceRoot: WORKSPACE_ROOT,
      skillId: "cartoon-3d",
      maxRepairs: 2,
      cacheDir,
      provider: alwaysBrokenProvider,
    });

    expect(res.ok).toBe(false);
    expect(res.bundle).toBeNull();
    expect(calls).toBe(3); // 1 initial + 2 repair rounds
    expect(res.repairsUsed).toBe(2);
    expect(res.errors.length).toBeGreaterThan(0);
    expect(res.copyErrorsText).toContain("spaceship_bridge");
  });

  it("caches valid responses on disk so repeated runs consume zero provider calls", async () => {
    const cacheDir = makeTempDir("meocam-m7-diskcache-");
    let providerCalls = 0;
    const fakeProvider: LlmProvider = {
      name: "fake-gemini",
      async generateJson(req) {
        providerCalls += 1;
        return {
          rawText: JSON.stringify(buildValidDraft("stickman", "Cache Test", "Chào các bạn nhỏ!")),
          model: req.model,
          retryCount: 0,
        };
      },
    };

    const first = await generateVideoFromIdea({
      idea: "Vì sao lá cây có màu xanh?",
      workspaceRoot: WORKSPACE_ROOT,
      skillId: "stickman",
      cacheDir,
      provider: fakeProvider,
    });
    expect(first.ok).toBe(true);
    expect(first.cached).toBe(false);
    expect(providerCalls).toBe(1);

    // Second identical call must hit cache with 0 provider calls
    const second = await generateVideoFromIdea({
      idea: "Vì sao lá cây có màu xanh?",
      workspaceRoot: WORKSPACE_ROOT,
      skillId: "stickman",
      cacheDir,
      provider: fakeProvider,
    });
    expect(second.ok).toBe(true);
    expect(second.cached).toBe(true);
    expect(second.sourceMd).toBe(first.sourceMd);
    expect(providerCalls).toBe(1);

    // Bypassing cache forces a fresh provider call
    const third = await generateVideoFromIdea({
      idea: "Vì sao lá cây có màu xanh?",
      workspaceRoot: WORKSPACE_ROOT,
      skillId: "stickman",
      cacheDir,
      useCache: false,
      provider: fakeProvider,
    });
    expect(third.ok).toBe(true);
    expect(third.cached).toBe(false);
    expect(providerCalls).toBe(2);
  });

  it("uses Interactions API payload shape, retries 429 with backoff, and maps errors without leaking API keys", async () => {
    const capturedPayloads: GeminiInteractionPayload[] = [];
    const sleepCalls: number[] = [];
    let attempt = 0;

    const provider = new GeminiLlmProvider({
      apiKey: "AIzaFakeSecretKeyForUnitTest999999",
      retryDelaysMs: [10, 20],
      sleep: async (ms) => {
        sleepCalls.push(ms);
      },
      clientFactory: () => ({
        interactions: {
          async create(payload) {
            capturedPayloads.push(payload);
            attempt += 1;
            if (attempt <= 2) {
              const err = new Error("429 RESOURCE_EXHAUSTED: Quota exceeded");
              (err as Error & { status?: number }).status = 429;
              throw err;
            }
            return { output_text: '{"ok":true}' };
          },
        },
      }),
    });

    const resp = await provider.generateJson({
      model: "gemini-helium",
      systemInstruction: "Be concise.",
      userPrompt: "Hello",
      schema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] },
    });

    expect(resp.rawText).toBe('{"ok":true}');
    expect(resp.retryCount).toBe(2);
    expect(sleepCalls).toEqual([10, 20]);
    expect(capturedPayloads[0]).toMatchObject({
      model: "gemini-helium",
      input: "Hello",
      system_instruction: "Be concise.",
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
      },
    });

    // Invalid key error must scrub API key
    const invalidKeyProvider = new GeminiLlmProvider({
      apiKey: "AIzaSuperSecretKeyShouldNeverLeak1234",
      retryDelaysMs: [5],
      sleep: async () => undefined,
      clientFactory: () => ({
        interactions: {
          async create() {
            const err = new Error("403 PERMISSION_DENIED for key AIzaSuperSecretKeyShouldNeverLeak1234");
            (err as Error & { status?: number }).status = 403;
            throw err;
          },
        },
      }),
    });

    await expect(
      invalidKeyProvider.generateJson({
        model: "gemini-helium",
        systemInstruction: "s",
        userPrompt: "u",
      }),
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof LlmError &&
        err.code === "INVALID_KEY" &&
        !err.message.includes("AIzaSuperSecretKeyShouldNeverLeak1234")
      );
    });

    // 404 model not found
    const notFoundProvider = new GeminiLlmProvider({
      apiKey: "AIzaAnotherTestKey1234567890",
      retryDelaysMs: [],
      clientFactory: () => ({
        interactions: {
          async create() {
            const err = new Error("404 NOT_FOUND: model retired");
            (err as Error & { status?: number }).status = 404;
            throw err;
          },
        },
      }),
    });
    await expect(
      notFoundProvider.generateJson({
        model: "retired-model",
        systemInstruction: "s",
        userPrompt: "u",
      }),
    ).rejects.toSatisfy((err: unknown) => err instanceof LlmError && err.code === "MODEL_NOT_FOUND");

    // Missing API key
    const prevKey = process.env["GEMINI_API_KEY"];
    delete process.env["GEMINI_API_KEY"];
    try {
      const noKeyProvider = new GeminiLlmProvider();
      await expect(
        noKeyProvider.generateJson({
          model: "gemini-helium",
          systemInstruction: "s",
          userPrompt: "u",
        }),
      ).rejects.toSatisfy((err: unknown) => err instanceof LlmError && err.code === "MISSING_API_KEY");
    } finally {
      if (prevKey !== undefined) process.env["GEMINI_API_KEY"] = prevKey;
    }

    expect(sanitizeSecretsFromText("Error with AIzaFakeSecretKey1234567890")).not.toContain(
      "AIzaFakeSecretKey1234567890",
    );
  });

  it("loads local .env safely without overwriting existing process.env variables", () => {
    const dir = makeTempDir("meocam-m7-env-");
    fs.writeFileSync(
      path.join(dir, ".env"),
      [
        "# comment line",
        'MEOCAM_TEST_NEW="hello_world"',
        "MEOCAM_TEST_EXISTING=from_dotenv",
      ].join("\n"),
      "utf8",
    );

    process.env["MEOCAM_TEST_EXISTING"] = "from_shell";
    delete process.env["MEOCAM_TEST_NEW"];

    try {
      const res = loadDotEnvIfPresent(dir);
      expect(res.loaded).toBe(true);
      expect(process.env["MEOCAM_TEST_NEW"]).toBe("hello_world");
      expect(process.env["MEOCAM_TEST_EXISTING"]).toBe("from_shell");
    } finally {
      delete process.env["MEOCAM_TEST_NEW"];
      delete process.env["MEOCAM_TEST_EXISTING"];
    }
  });
});
