import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  generateVideoFromIdea,
  getGeminiEnvStatus,
  LlmError,
  loadDotEnvIfPresent,
} from "@meocam/llm";
import { materializeProjectFiles, updateJobState, writeFileAtomic } from "@meocam/pipeline";
import { createSyntheticAudioProviders, runProjectBuild } from "@meocam/render";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workspaceRoot = path.resolve(__dirname, "..");

const BATCH_TEST_IDEAS: Array<{ idea: string; skillId: string }> = [
  {
    idea: "Vì sao mèo hay ngủ ban ngày rồi chạy rầm rầm lúc nửa đêm?",
    skillId: "cartoon-3d",
  },
  {
    idea: "3 mẹo uống nước đúng giờ giúp học bài tỉnh táo hơn",
    skillId: "stickman",
  },
  {
    idea: "Vì sao bầu trời có màu xanh còn hoàng hôn lại có màu cam?",
    skillId: "stickman",
  },
  {
    idea: "Méo Cam đặt báo thức 6 giờ sáng nhưng bấm ngủ thêm 5 phút",
    skillId: "cartoon-3d",
  },
  {
    idea: "Tại sao ăn sáng đầy đủ lại giúp não nhớ bài nhanh hơn?",
    skillId: "stickman",
  },
];

interface CliArgs {
  idea: string;
  skillId?: string | undefined;
  channelId: string;
  model?: string | undefined;
  outPath?: string | undefined;
  projectDir?: string | undefined;
  build: boolean;
  fakeAudio: boolean;
  useCache: boolean;
  batchTest: boolean;
  json: boolean;
  help: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const positional: string[] = [];
  let skillId: string | undefined;
  let channelId = "meo-cam";
  let model: string | undefined;
  let outPath: string | undefined;
  let projectDir: string | undefined;
  let build = false;
  let fakeAudio = false;
  let useCache = true;
  let batchTest = false;
  let json = false;
  let help = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? "";
    if (arg === "--skill" && argv[i + 1]) {
      skillId = argv[i + 1];
      i += 1;
    } else if (arg === "--channel" && argv[i + 1]) {
      channelId = argv[i + 1] ?? "meo-cam";
      i += 1;
    } else if (arg === "--model" && argv[i + 1]) {
      model = argv[i + 1];
      i += 1;
    } else if (arg === "--out" && argv[i + 1]) {
      outPath = path.resolve(argv[i + 1] ?? "");
      i += 1;
    } else if (arg === "--project-dir" && argv[i + 1]) {
      projectDir = path.resolve(argv[i + 1] ?? "");
      i += 1;
    } else if (arg === "--build") {
      build = true;
    } else if (arg === "--fake-audio") {
      fakeAudio = true;
    } else if (arg === "--no-cache") {
      useCache = false;
    } else if (arg === "--batch-test") {
      batchTest = true;
    } else if (arg === "--json") {
      json = true;
    } else if (arg === "--help" || arg === "-h") {
      help = true;
    } else if (!arg.startsWith("-")) {
      positional.push(arg);
    }
  }

  return {
    idea: positional.join(" ").trim(),
    skillId,
    channelId,
    model,
    outPath,
    projectDir,
    build,
    fakeAudio,
    useCache,
    batchTest,
    json,
    help,
  };
}

function printUsage(): void {
  console.log(`Usage:
  pnpm studio:idea "<ý tưởng tiếng Việt>" [options]
  pnpm studio:idea --batch-test [options]

Options:
  --skill <id>          Skill ID (cartoon-3d | stickman). Default: cartoon-3d
  --channel <id>        Channel ID. Default: meo-cam
  --model <name>        Override GEMINI_MODEL_MAIN (default from env or gemini-helium)
  --out <path>          Write generated video.md to a file
  --project-dir <dir>   Materialize full project directory (source.md + project/script/say/shots JSON)
  --build               Also run full audio + stills + MP4 render (requires --project-dir or creates projects/<slug>)
  --fake-audio          Use synthetic audio providers when --build is set (for fast dry testing)
  --no-cache            Bypass .cache/llm disk cache
  --batch-test          Run 5 diverse Vietnamese ideas and assert all 5 pass within <= 2 repairs
  --json                Print machine-readable JSON output`);
}

async function runBatch(args: CliArgs): Promise<void> {
  const results: Array<{
    index: number;
    idea: string;
    skillId: string;
    ok: boolean;
    model: string;
    roundsUsed: number;
    repairsUsed: number;
    cached: boolean;
    shotCount: number;
    lineCount: number;
    errorCount: number;
    warningCount: number;
    firstError?: string | undefined;
  }> = [];

  for (let i = 0; i < BATCH_TEST_IDEAS.length; i += 1) {
    const item = BATCH_TEST_IDEAS[i]!;
    const skillId = args.skillId ?? item.skillId;
    const res = await generateVideoFromIdea({
      idea: item.idea,
      workspaceRoot,
      skillId,
      channelId: args.channelId,
      model: args.model,
      maxRepairs: 2,
      useCache: args.useCache,
      onLog: args.json ? undefined : (m) => console.error(`[idea ${i + 1}/5] ${m}`),
    });
    results.push({
      index: i + 1,
      idea: item.idea,
      skillId,
      ok: res.ok && res.repairsUsed <= 2,
      model: res.model,
      roundsUsed: res.roundsUsed,
      repairsUsed: res.repairsUsed,
      cached: res.cached,
      shotCount: res.stats?.shotCount ?? 0,
      lineCount: res.stats?.lineCount ?? 0,
      errorCount: res.errors.length,
      warningCount: res.warnings.length,
      firstError: res.errors[0]?.message,
    });
  }

  const passed = results.filter((r) => r.ok).length;
  const allOk = passed === results.length;

  if (args.json) {
    console.log(
      JSON.stringify(
        {
          ok: allOk,
          passed,
          total: results.length,
          results,
        },
        null,
        2,
      ),
    );
  } else {
    console.log(`\nM7 Batch Idea Check: ${passed}/${results.length} VALID (max 2 repairs)`);
    for (const r of results) {
      console.log(
        `  [${r.ok ? "PASS" : "FAIL"}] #${r.index} (${r.skillId}) repairs=${r.repairsUsed} cached=${r.cached} shots=${r.shotCount} lines=${r.lineCount} — ${r.idea}`,
      );
      if (r.firstError) {
        console.log(`         error: ${r.firstError}`);
      }
    }
  }

  if (!allOk) {
    process.exit(1);
  }
}

async function main(): Promise<void> {
  loadDotEnvIfPresent(workspaceRoot);
  const args = parseArgs(process.argv.slice(2));

  if (args.help) {
    printUsage();
    return;
  }

  const envStatus = getGeminiEnvStatus();
  if (!envStatus.hasGeminiKey) {
    const errPayload = {
      ok: false,
      code: "MISSING_API_KEY",
      error: "Chưa cấu hình GEMINI_API_KEY trong môi trường hoặc file .env.",
      hint: "Sao chép .env.example thành .env và điền GEMINI_API_KEY (không commit .env). Hoặc dùng chế độ không cần API key với `pnpm studio:guide`.",
    };
    if (args.json) {
      console.log(JSON.stringify(errPayload, null, 2));
    } else {
      console.error(`[idea] ${errPayload.error}`);
      console.error(`[idea] Gợi ý: ${errPayload.hint}`);
    }
    process.exit(1);
  }

  if (args.batchTest) {
    await runBatch(args);
    return;
  }

  if (!args.idea) {
    printUsage();
    process.exit(1);
  }

  const skillId = args.skillId ?? "cartoon-3d";
  const res = await generateVideoFromIdea({
    idea: args.idea,
    workspaceRoot,
    skillId,
    channelId: args.channelId,
    model: args.model,
    maxRepairs: 2,
    useCache: args.useCache,
    onLog: args.json ? undefined : (m) => console.error(m),
  });

  if (!res.ok || !res.bundle) {
    if (args.json) {
      console.log(
        JSON.stringify(
          {
            ok: false,
            model: res.model,
            skillId: res.skillId,
            roundsUsed: res.roundsUsed,
            repairsUsed: res.repairsUsed,
            errors: res.errors,
            warnings: res.warnings,
            copyErrorsText: res.copyErrorsText,
          },
          null,
          2,
        ),
      );
    } else {
      console.error(
        `[idea] Failed to produce a valid project after ${res.repairsUsed} repair rounds (${res.errors.length} errors).`,
      );
      console.error(res.copyErrorsText);
    }
    process.exit(1);
  }

  if (args.outPath) {
    fs.mkdirSync(path.dirname(args.outPath), { recursive: true });
    writeFileAtomic(args.outPath, res.sourceMd);
  }

  let materializedDir: string | null = null;
  if (args.projectDir || args.build) {
    materializedDir = args.projectDir ?? path.join(workspaceRoot, "projects", res.bundle.project.slug);
    fs.mkdirSync(materializedDir, { recursive: true });
    materializeProjectFiles(materializedDir, res.sourceMd, res.bundle);
    updateJobState(materializedDir, "parsed", null);
  }

  let buildSummary: Record<string, unknown> | null = null;
  if (args.build && materializedDir) {
    const sourceMarkdownPath = path.join(materializedDir, "source.md");
    const fakeProviders = args.fakeAudio ? createSyntheticAudioProviders() : undefined;
    const buildRes = await runProjectBuild({
      workspaceRoot,
      sourceMarkdownPath,
      projectDir: materializedDir,
      resume: true,
      commandName: "studio:idea:build",
      ttsProvider: fakeProviders?.ttsProvider,
      alignProvider: fakeProviders?.alignProvider,
      onLog: args.json ? undefined : (m) => console.error(m),
    });
    buildSummary = {
      ok: buildRes.ok,
      outMp4Path: buildRes.render?.outMp4Path ?? null,
      videoQa: buildRes.render?.videoQa ?? null,
      section7Qa: buildRes.render?.section7Qa ?? null,
      captureFps: buildRes.render?.captureFps ?? null,
    };
    if (!buildRes.ok) {
      if (args.json) {
        console.log(
          JSON.stringify(
            {
              ok: false,
              generated: true,
              projectDir: materializedDir,
              build: buildSummary,
            },
            null,
            2,
          ),
        );
      } else {
        console.error("[idea] Generated valid script, but full video build failed.");
      }
      process.exit(1);
    }
  }

  if (args.json) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          model: res.model,
          skillId: res.skillId,
          channelId: res.channelId,
          slug: res.bundle.project.slug,
          title: res.bundle.project.title,
          roundsUsed: res.roundsUsed,
          repairsUsed: res.repairsUsed,
          cached: res.cached,
          stats: res.stats,
          warnings: res.warnings,
          outPath: args.outPath ?? null,
          projectDir: materializedDir,
          build: buildSummary,
          sourceMd: res.sourceMd,
        },
        null,
        2,
      ),
    );
  } else {
    console.log(
      `VALID — "${res.bundle.project.title}" (${res.skillId}, model=${res.model}, repairs=${res.repairsUsed}, cached=${res.cached})`,
    );
    if (args.outPath) console.log(`Saved markdown: ${args.outPath}`);
    if (materializedDir) console.log(`Project dir: ${materializedDir}`);
    if (buildSummary?.["outMp4Path"]) console.log(`Rendered MP4: ${String(buildSummary["outMp4Path"])}`);
    if (!args.outPath && !materializedDir) {
      console.log("\n" + res.sourceMd);
    }
  }
}

main().catch((err) => {
  if (err instanceof LlmError) {
    console.error(`[idea] ${err.code}: ${err.message}`);
    if (err.hint) console.error(`[idea] Gợi ý: ${err.hint}`);
  } else {
    console.error(`[idea] Error:`, err instanceof Error ? err.message : String(err));
  }
  process.exit(1);
});
