import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadDotEnvIfPresent } from "@meocam/llm";
import {
  SERVER_DEFAULT_HOST,
  SERVER_DEFAULT_PORT,
  startStudioServer,
} from "../apps/server/src/index.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workspaceRoot = path.resolve(__dirname, "..");
loadDotEnvIfPresent(workspaceRoot);

interface CliArgs {
  host?: string | undefined;
  port?: number | undefined;
  projectsDir?: string | undefined;
  openBrowser: boolean;
  previewMode: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  let host: string | undefined;
  let port: number | undefined;
  let projectsDir: string | undefined;
  let openBrowser = false;
  let previewMode = Boolean(process.env["PORT"]);

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--host" && argv[i + 1]) {
      host = argv[i + 1];
      i += 1;
    } else if (arg === "--port" && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1] ?? "", 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        port = parsed;
      }
      i += 1;
    } else if (arg === "--projects-dir" && argv[i + 1]) {
      projectsDir = path.resolve(argv[i + 1] ?? "");
      i += 1;
    } else if (arg === "--open") {
      openBrowser = true;
    } else if (arg === "--no-open") {
      openBrowser = false;
    } else if (arg === "--preview") {
      previewMode = true;
    }
  }

  return { host, port, projectsDir, openBrowser, previewMode };
}

function tryOpenBrowser(url: string): void {
  try {
    if (process.platform === "win32") {
      const child = spawn("cmd.exe", ["/c", "start", "", url], {
        detached: true,
        stdio: "ignore",
      });
      child.unref();
    } else if (process.platform === "darwin") {
      const child = spawn("open", [url], { detached: true, stdio: "ignore" });
      child.unref();
    }
  } catch {
    // Non-fatal: user can open the printed URL manually
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const envPort = process.env["PORT"] ? Number.parseInt(process.env["PORT"], 10) : undefined;
  const isContainerPreview =
    args.previewMode || (typeof envPort === "number" && Number.isFinite(envPort));

  const host =
    args.host ??
    process.env["HOST"] ??
    (isContainerPreview ? "0.0.0.0" : SERVER_DEFAULT_HOST);
  const port =
    args.port ??
    (typeof envPort === "number" && Number.isFinite(envPort) ? envPort : SERVER_DEFAULT_PORT);

  const webDistIndex = path.join(workspaceRoot, "apps", "web", "dist", "index.html");
  if (!fs.existsSync(webDistIndex)) {
    console.warn(
      "[studio] Web UI bundle (apps/web/dist/index.html) not found yet. Run `pnpm build` first to serve the Editing Bench UI.",
    );
  }

  const started = await startStudioServer({
    workspaceRoot,
    projectsRoot: args.projectsDir,
    host,
    port,
    allowPreviewHosts: isContainerPreview,
    maxPortRetries: isContainerPreview ? 0 : 15,
  });

  console.log(`Méo Cam Studio ready at ${started.url} (bound ${started.host}:${started.port})`);
  if (args.openBrowser && !isContainerPreview) {
    tryOpenBrowser(started.url);
  }

  const shutdown = async () => {
    await started.app.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[studio] Failed to start server:", err);
  process.exit(1);
});
