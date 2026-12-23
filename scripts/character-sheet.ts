import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeJsonAtomic } from "@meocam/pipeline";
import {
  CHARACTER_PRESETS,
  buildCharacterSheetHtml,
  resolveSharedSceneAsset,
} from "@meocam/shared-scene";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workspaceRoot = path.resolve(__dirname, "..");

function printUsage(): void {
  process.stderr.write(
    "Usage: pnpm studio:charsheet [--character meo|ban|all] [--out-dir <dir>] [--json]\n",
  );
}

const args = process.argv.slice(2);
let characterArg = "all";
let outDirArg = path.join(".tmp", "m3a-charsheet");
let jsonMode = false;

for (let i = 0; i < args.length; i += 1) {
  const arg = args[i]!;
  if (arg === "--help" || arg === "-h") {
    printUsage();
    process.exit(0);
  } else if (arg === "--json") {
    jsonMode = true;
  } else if (arg === "--character" && args[i + 1]) {
    characterArg = args[++i]!;
  } else if (arg === "--out-dir" && args[i + 1]) {
    outDirArg = args[++i]!;
  } else {
    process.stderr.write(`Unknown argument: ${arg}\n`);
    printUsage();
    process.exit(1);
  }
}

const allIds = Object.keys(CHARACTER_PRESETS);
const targetIds = characterArg === "all" ? allIds : [characterArg];
for (const id of targetIds) {
  if (!CHARACTER_PRESETS[id]) {
    process.stderr.write(`Unknown character '${id}'. Available: ${allIds.join(", ")}\n`);
    process.exit(1);
  }
}

const outDir = path.resolve(process.cwd(), outDirArg);
fs.mkdirSync(outDir, { recursive: true });

const html = buildCharacterSheetHtml();
const { chromium } = await import("playwright");

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--enable-webgl", "--ignore-gpu-blocklist"],
});

interface SheetRenderReport {
  ok: boolean;
  characterId: string;
  displayName: string;
  glVendor: string;
  glRenderer: string;
  usesHardwareGpu: boolean;
  gridCount: number;
  allGridOk: boolean;
  allStripOk: boolean;
  deterministicMatch: boolean;
  groundOffsetY: number | null;
  pngPath: string;
  pngSha256: string;
  reportJsonPath: string;
}

const reports: SheetRenderReport[] = [];

try {
  const context = await browser.newContext({
    viewport: { width: 2048, height: 1720 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();

  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") pageErrors.push(msg.text());
  });

  // Security (Section 12): block ALL external network traffic; serve only local whitelisted modules
  await page.route("**/*", async (route) => {
    const url = route.request().url();
    if (url === "http://meocam.local/character-sheet.html") {
      await route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: html,
      });
      return;
    }
    const localAsset = resolveSharedSceneAsset(url, workspaceRoot);
    if (localAsset.allowed && localAsset.filePath && localAsset.contentType) {
      await route.fulfill({
        status: 200,
        contentType: localAsset.contentType,
        body: fs.readFileSync(localAsset.filePath, "utf8"),
      });
      return;
    }
    await route.abort();
  });

  await page.goto("http://meocam.local/character-sheet.html", { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);

  try {
    await page.waitForFunction(
      () => Boolean((window as unknown as { __M3A_READY?: boolean }).__M3A_READY),
      undefined,
      { timeout: 15_000 },
    );
  } catch (err) {
    throw new Error(
      `Character sheet renderer failed to initialize (${(err as Error).message}). Page errors: ${pageErrors.join(" | ") || "none"}`,
    );
  }

  for (const charId of targetIds) {
    const res = await page.evaluate(async (id: string) => {
      return await (
        window as unknown as {
          renderCharacterSheet: (cid: string) => Promise<Record<string, unknown>>;
        }
      ).renderCharacterSheet(id);
    }, charId);

    const pngPath = path.join(outDir, `character-sheet-${charId}.png`);
    const reportJsonPath = path.join(outDir, `character-sheet-${charId}.json`);
    const pngBuf = await page.screenshot({ path: pngPath, type: "png" });
    const pngSha256 = crypto.createHash("sha256").update(pngBuf).digest("hex");

    const fullReport = {
      ...res,
      pngPath,
      pngSha256,
      pageErrors,
    };
    writeJsonAtomic(reportJsonPath, fullReport);

    reports.push({
      ok: Boolean(res.ok) && pageErrors.length === 0,
      characterId: String(res.characterId),
      displayName: String(res.displayName),
      glVendor: String(res.glVendor),
      glRenderer: String(res.glRenderer),
      usesHardwareGpu: Boolean(res.usesHardwareGpu),
      gridCount: Number(res.gridCount),
      allGridOk: Boolean(res.allGridOk),
      allStripOk: Boolean(res.allStripOk),
      deterministicMatch: Boolean(res.deterministicMatch),
      groundOffsetY: typeof res.groundOffsetY === "number" ? res.groundOffsetY : null,
      pngPath,
      pngSha256,
      reportJsonPath,
    });
  }
} finally {
  await browser.close();
}

const allOk = reports.every((r) => r.ok);

if (jsonMode) {
  process.stdout.write(`${JSON.stringify({ ok: allOk, outDir, sheets: reports }, null, 2)}\n`);
} else {
  process.stdout.write("\n--- M3a Character Sheet Summary ---\n");
  for (const r of reports) {
    process.stdout.write(
      `${r.displayName} (${r.characterId}) : ${r.ok ? "PASS" : "FAIL"} | ` +
        `grid=${r.gridCount} (ok=${r.allGridOk}) | strip=${r.allStripOk} | ` +
        `det=${r.deterministicMatch} | groundY=${r.groundOffsetY}\n`,
    );
    process.stdout.write(`  GPU : ${r.glRenderer} (hardware=${r.usesHardwareGpu})\n`);
    process.stdout.write(`  PNG : ${r.pngPath}\n`);
  }
}

if (!allOk) {
  process.exitCode = 1;
}
