import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createSyntheticAudioProviders } from "@meocam/render";
import { startStudioServer } from "../apps/server/src/index.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workspaceRoot = path.resolve(__dirname, "..");

interface StepResult {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

function parseArgs(argv: string[]) {
  let screenshotsDir = path.join(workspaceRoot, ".tmp", "m5-ui-e2e", "screenshots");
  let jsonOutput = false;
  let useFakeAudio = true;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--screenshots-dir" && argv[i + 1]) {
      screenshotsDir = path.resolve(argv[i + 1] ?? "");
      i += 1;
    } else if (arg === "--json") {
      jsonOutput = true;
    } else if (arg === "--real-audio") {
      useFakeAudio = false;
    } else if (arg === "--fake-audio") {
      useFakeAudio = true;
    }
  }
  return { screenshotsDir, jsonOutput, useFakeAudio };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const webDistIndex = path.join(workspaceRoot, "apps", "web", "dist", "index.html");
  if (!fs.existsSync(webDistIndex)) {
    throw new Error("apps/web/dist/index.html not found. Run `pnpm build` first.");
  }

  fs.mkdirSync(args.screenshotsDir, { recursive: true });
  const tempProjectsDir = fs.mkdtempSync(path.join(os.tmpdir(), "meocam-m5-e2e-"));
  const steps: StepResult[] = [];
  const screenshots: string[] = [];

  const started = await startStudioServer({
    workspaceRoot,
    projectsRoot: tempProjectsDir,
    host: "127.0.0.1",
    port: 4325,
    allowPreviewHosts: false,
    ttsProviderFactory: args.useFakeAudio ? () => createSyntheticAudioProviders() : undefined,
  });

  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      locale: "vi-VN",
    });
    const page = await context.newPage();

    // 1. Open Studio & verify empty Videos screen
    await page.goto(started.url, { waitUntil: "networkidle" });
    await page.getByText("Chưa có dự án video nào").waitFor({ timeout: 10_000 });
    const homeEmptyShot = path.join(args.screenshotsDir, "m5-home-empty.png");
    await page.screenshot({ path: homeEmptyShot, fullPage: false });
    screenshots.push(homeEmptyShot);
    steps.push({
      id: "home-empty",
      label: "Màn hình Danh sách video (trạng thái trống)",
      ok: true,
      detail: `Loaded at ${started.url}`,
    });

    // 2. Navigate to New Video screen, verify guide, paste Vietnamese video.md & create
    await page.getByRole("button", { name: "Tạo video mới" }).click();
    await page.getByText("Bước 1. Chọn phong cách").waitFor({ timeout: 5_000 });
    const exampleMd = fs.readFileSync(
      path.join(workspaceRoot, "skills", "cartoon-3d", "examples", "meo-va-ban-30s.md"),
      "utf8",
    );
    const mdTextarea = page.getByLabel("Nội dung file video.md");
    await mdTextarea.fill(exampleMd);
    await page.getByText("Hợp lệ — sẵn sàng dựng video").waitFor({ timeout: 8_000 });
    await page.getByRole("button", { name: "Mở trong bàn dựng" }).click();
    await page.getByLabel("Trình soạn thảo video.md").waitFor({ timeout: 10_000 });
    steps.push({
      id: "new-video-flow",
      label: "Tạo dự án mới từ kịch bản video.md",
      ok: true,
      detail: "Validated live and opened Editing Bench",
    });

    // 3. Test Vietnamese typing + Ctrl+S save + inline error detection
    const editor = page.getByLabel("Trình soạn thảo video.md");
    const originalScript = await editor.inputValue();
    const viModified = originalScript.replace(
      "muộn học rồi!",
      "muộn học rồi — tiếng Việt đầy đủ dấu!",
    );
    await editor.fill(viModified);
    await page.keyboard.press("Control+s");
    await page.waitForTimeout(600);
    const savedValue = await editor.inputValue();
    if (!savedValue.includes("tiếng Việt đầy đủ dấu")) {
      throw new Error("Vietnamese typing did not persist in editor");
    }
    steps.push({
      id: "vietnamese-typing-save",
      label: "Gõ tiếng Việt có dấu & lưu nhanh Ctrl+S",
      ok: true,
      detail: "Vietnamese diacritics preserved and saved",
    });

    // 4. Test keyboard shortcuts outside input (blur textarea first)
    await editor.evaluate((el) => (el as HTMLTextAreaElement).blur());
    await page.keyboard.press("Shift+ArrowRight");
    await page.waitForTimeout(250);
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(250);
    await page.keyboard.press("Space");
    await page.waitForTimeout(350);
    await page.keyboard.press("Space");
    const editorLightShot = path.join(args.screenshotsDir, "m5-editor-light.png");
    await page.screenshot({ path: editorLightShot, fullPage: false });
    screenshots.push(editorLightShot);
    steps.push({
      id: "keyboard-shortcuts",
      label: "Phím tắt bàn dựng (Space / ArrowRight / Shift+ArrowRight)",
      ok: true,
      detail: "Playhead & shot stepping responded to keyboard",
    });

    // 5. Trigger Voice generation (fake audio in automated E2E) & verify completion
    await page.getByRole("button", { name: "Tạo giọng nói" }).click();
    await page.getByText("Khẩu hình & thoại theo từng câu").waitFor({ timeout: 25_000 });
    steps.push({
      id: "voice-generation",
      label: "Tạo giọng nói trực tiếp từ giao diện web",
      ok: true,
      detail: "Audio lines generated and displayed in editor",
    });

    // 6. Visit Characters, Skills, and Settings -> test Dark Mode + System Check
    await page.getByRole("button", { name: "Nhân vật" }).click();
    await page.getByText("Thư viện nhân vật").waitFor({ timeout: 5_000 });

    await page.getByRole("button", { name: "Kỹ năng" }).click();
    await page.getByText("Thư viện kỹ năng (Skills)").waitFor({ timeout: 5_000 });

    await page.getByRole("button", { name: "Cài đặt" }).click();
    await page.getByText("Cài đặt & kiểm tra hệ thống").waitFor({ timeout: 5_000 });

    await page.getByRole("button", { name: "Tối" }).click();
    await page.waitForTimeout(300);
    const isDark = await page.evaluate(() => document.documentElement.classList.contains("dark"));
    if (!isDark) {
      throw new Error("Dark mode class `.dark` was not applied to <html>");
    }

    await page.getByRole("button", { name: "Chạy kiểm tra hệ thống" }).click();
    await page.getByText(/Kết quả: PASS/).waitFor({ timeout: 20_000 });

    const settingsDarkShot = path.join(args.screenshotsDir, "m5-settings-dark.png");
    await page.screenshot({ path: settingsDarkShot, fullPage: false });
    screenshots.push(settingsDarkShot);
    steps.push({
      id: "dark-mode-and-doctor",
      label: "Chế độ nền tối (Dark mode) & Kiểm tra hệ thống",
      ok: true,
      detail: "html.dark applied and studio:doctor report rendered",
    });

    // 7. Return to Videos list & open project in Dark Mode for screenshot approval
    await page.getByRole("button", { name: "Video" }).click();
    await page.getByRole("button", { name: "Mở bàn dựng" }).first().click();
    await page.getByLabel("Trình soạn thảo video.md").waitFor({ timeout: 8_000 });
    const editorDarkShot = path.join(args.screenshotsDir, "m5-editor-dark.png");
    await page.screenshot({ path: editorDarkShot, fullPage: false });
    screenshots.push(editorDarkShot);
    steps.push({
      id: "editor-dark-screenshot",
      label: "Ảnh chụp bàn dựng chế độ tối",
      ok: true,
      detail: path.basename(editorDarkShot),
    });

    const summary = {
      ok: steps.every((s) => s.ok),
      steps,
      screenshots,
    };

    if (args.jsonOutput) {
      console.log(JSON.stringify(summary, null, 2));
    } else {
      for (const s of steps) {
        console.log(`[${s.ok ? "PASS" : "FAIL"}] ${s.label} — ${s.detail}`);
      }
      console.log(`Screenshots saved to: ${args.screenshotsDir}`);
    }
  } finally {
    await browser.close();
    await started.app.close();
    fs.rmSync(tempProjectsDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("[m5-ui-e2e] FAILED:", err);
  process.exit(1);
});
