import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workspaceRoot = path.resolve(__dirname, "..");

function escapeHtml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function readSafeFile(relPath: string): string {
  const fullPath = path.join(workspaceRoot, relPath);
  try {
    return fs.readFileSync(fullPath, "utf8");
  } catch {
    return "";
  }
}

function renderStatusPage(): string {
  const progress = readSafeFile(path.join("docs", "progress.md"));
  const channelRaw = readSafeFile(path.join("channels", "meo-cam", "channel.json"));
  const skillRaw = readSafeFile(path.join("skills", "cartoon-3d", "skill.json"));

  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Méo Cam Studio — Trạng thái M3b</title>
  <style>
    :root {
      --bg: #EEF0F3;
      --surface: #FFFFFF;
      --ink: #1B1F27;
      --muted: #596070;
      --accent: #F26B1D;
      --ok: #0F766E;
      --border: #D8DCE3;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
      background: var(--bg);
      color: var(--ink);
      line-height: 1.5;
    }
    .wrap {
      max-width: 960px;
      margin: 0 auto;
      padding: 24px 16px 48px;
    }
    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 16px 20px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      margin-bottom: 16px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      font-weight: 700;
      font-size: 20px;
    }
    .dot {
      width: 12px;
      height: 12px;
      border-radius: 999px;
      background: var(--accent);
      display: inline-block;
    }
    .tag {
      font-size: 12px;
      font-weight: 600;
      color: var(--ink);
      background: var(--accent);
      padding: 4px 10px;
      border-radius: 6px;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 16px;
      margin-bottom: 16px;
    }
    .panel {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 16px 20px;
    }
    h2 {
      margin: 0 0 8px;
      font-size: 16px;
    }
    p {
      margin: 0 0 8px;
      color: var(--muted);
      font-size: 14px;
    }
    pre {
      margin: 0;
      padding: 12px;
      background: #F6F7F9;
      border: 1px solid var(--border);
      border-radius: 6px;
      overflow-x: auto;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12px;
      white-space: pre-wrap;
      word-break: break-word;
    }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 13px;
      background: #F0F2F6;
      padding: 2px 6px;
      border-radius: 4px;
    }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div class="brand"><span class="dot"></span>Méo Cam Studio</div>
      <span class="tag">M3b — Playwright Engine &amp; Cartoon-3D MP4</span>
    </header>

    <div class="panel" style="margin-bottom: 16px;">
      <h2>Trạng thái hiện tại</h2>
      <p><strong>M0, M1, M2 đã hoàn thành</strong>; đã nâng cấp nhân vật 2D-trong-3D (sửa lỗi nháy mắt &amp; mắt góc 3/4) và hoàn thiện <strong>Milestone M3b</strong> (engine render Playwright theo chunk 300 khung hình, 2 bối cảnh 3 lớp, 3 góc máy, phụ đề tiếng Việt Be Vietnam Pro, xuất MP4 30 giây qua <code>pnpm studio:render</code>). Giao diện biên tập đầy đủ sẽ dựng ở <strong>M5</strong> theo <code>PLAN.md</code>.</p>
      <p>Lệnh kiểm chứng M3b trên Windows PowerShell: <code>powershell -NoProfile -ExecutionPolicy Bypass -File ".\\scripts\\windows\\m3b-check.ps1"</code></p>
    </div>

    <div class="grid">
      <div class="panel">
        <h2>Kênh: channels/meo-cam/channel.json</h2>
        <pre>${escapeHtml(channelRaw)}</pre>
      </div>
      <div class="panel">
        <h2>Skill: skills/cartoon-3d/skill.json</h2>
        <pre>${escapeHtml(skillRaw)}</pre>
      </div>
    </div>

    <div class="panel">
      <h2>Tiến độ: docs/progress.md</h2>
      <pre>${escapeHtml(progress)}</pre>
    </div>
  </div>
</body>
</html>`;
}

const port = Number.parseInt(process.env.PORT ?? "3000", 10);
const host = "0.0.0.0";

const server = http.createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, milestone: "M3b" }));
    return;
  }

  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(renderStatusPage());
});

server.listen(port, host, () => {
  process.stdout.write(`Méo Cam Studio preview server listening on http://${host}:${port}\n`);
});
