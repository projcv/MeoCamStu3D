import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type CheckStatus = "PASS" | "WARN" | "FAIL";

export interface DoctorCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
  fixCommand?: string;
}

export interface HardwareSummary {
  platform: string;
  release: string;
  arch: string;
  cpuModel: string;
  cpuCores: number;
  totalRamGb: number;
  freeRamGb: number;
  freeDiskGb: number | null;
  gpuAdapters: string[];
}

export interface DoctorReport {
  timestamp: string;
  workspaceRoot: string;
  hardware: HardwareSummary;
  checks: DoctorCheck[];
  summary: {
    pass: number;
    warn: number;
    fail: number;
  };
}

export function runCommandSafe(
  command: string,
  args: readonly string[],
  timeoutMs = 8000,
): { ok: boolean; stdout: string; stderr: string; errorMessage?: string } {
  try {
    const stdout = execFileSync(command, [...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: timeoutMs,
      windowsHide: true,
    });
    return { ok: true, stdout: stdout.trim(), stderr: "" };
  } catch (err) {
    const e = err as { stdout?: string | Buffer; stderr?: string | Buffer; message?: string };
    const stdout = typeof e.stdout === "string" ? e.stdout.trim() : e.stdout?.toString("utf8").trim() ?? "";
    const stderr = typeof e.stderr === "string" ? e.stderr.trim() : e.stderr?.toString("utf8").trim() ?? "";
    return {
      ok: false,
      stdout,
      stderr,
      errorMessage: e.message ?? "Command execution failed",
    };
  }
}

export function extractFirstLine(text: string): string {
  const line = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  return line ?? "";
}

export function parseDiskFreeGb(targetPath: string): number | null {
  try {
    const stats = fs.statfsSync(targetPath);
    const bytes = Number(stats.bavail) * Number(stats.bsize);
    if (!Number.isFinite(bytes) || bytes < 0) return null;
    return Number((bytes / (1024 ** 3)).toFixed(2));
  } catch {
    return null;
  }
}

export function detectGpuAdapters(platform: NodeJS.Platform = process.platform): string[] {
  if (platform === "win32") {
    const res = runCommandSafe("powershell.exe", [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name",
    ]);
    if (res.ok && res.stdout) {
      return res.stdout
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
    }
    return [];
  }

  if (platform === "linux") {
    const res = runCommandSafe("lspci", []);
    if (res.ok && res.stdout) {
      return res.stdout
        .split(/\r?\n/)
        .filter((line) => /VGA|3D|Display/i.test(line))
        .map((line) => line.trim());
    }
    return [];
  }

  if (platform === "darwin") {
    const res = runCommandSafe("system_profiler", ["SPDisplaysDataType"]);
    if (res.ok && res.stdout) {
      return res.stdout
        .split(/\r?\n/)
        .filter((line) => /Chipset Model:/i.test(line))
        .map((line) => line.replace(/.*Chipset Model:\s*/i, "").trim());
    }
    return [];
  }

  return [];
}

export function collectHardwareSummary(workspaceRoot: string): HardwareSummary {
  const cpus = os.cpus();
  const cpuModel = cpus[0]?.model?.trim() || "Unknown CPU";
  const totalRamGb = Number((os.totalmem() / 1024 ** 3).toFixed(2));
  const freeRamGb = Number((os.freemem() / 1024 ** 3).toFixed(2));
  const freeDiskGb = parseDiskFreeGb(workspaceRoot);
  const gpuAdapters = detectGpuAdapters();

  return {
    platform: process.platform,
    release: os.release(),
    arch: process.arch,
    cpuModel,
    cpuCores: cpus.length,
    totalRamGb,
    freeRamGb,
    freeDiskGb,
    gpuAdapters,
  };
}

export function getVenvPythonPath(workerDir: string, platform: NodeJS.Platform = process.platform): string {
  return platform === "win32"
    ? path.join(workerDir, ".venv", "Scripts", "python.exe")
    : path.join(workerDir, ".venv", "bin", "python");
}

export function evaluateDiskCheck(freeDiskGb: number | null, minGb = 15): DoctorCheck {
  if (freeDiskGb === null) {
    return {
      id: "disk",
      label: "Free disk space",
      status: "WARN",
      detail: "Unable to read free disk space via fs.statfsSync",
    };
  }
  if (freeDiskGb < minGb) {
    return {
      id: "disk",
      label: "Free disk space",
      status: "FAIL",
      detail: `${freeDiskGb} GB free (recommended >= ${minGb} GB for models and renders)`,
      fixCommand: "Free at least 15 GB on the drive hosting this repository",
    };
  }
  return {
    id: "disk",
    label: "Free disk space",
    status: "PASS",
    detail: `${freeDiskGb} GB free`,
  };
}

export function parsePnpmVersionFromUserAgent(userAgent: string | undefined): string | null {
  if (!userAgent) return null;
  const match = /\bpnpm\/([^\s]+)/i.exec(userAgent);
  return match?.[1] ?? null;
}

export function detectPnpmVersion(
  platform: NodeJS.Platform = process.platform,
  userAgent: string | undefined = process.env.npm_config_user_agent,
): { ok: boolean; version: string } {
  // Direct executable works on POSIX and Windows if pnpm.exe is installed
  const directCmd = platform === "win32" ? "pnpm.exe" : "pnpm";
  const direct = runCommandSafe(directCmd, ["-v"]);
  if (direct.ok && direct.stdout) {
    return { ok: true, version: extractFirstLine(direct.stdout) };
  }

  // On Windows Node >= 20.12 / 25, execFileSync("pnpm.cmd") throws EINVAL (CVE-2024-27980).
  // Invoke cmd.exe with a fixed literal command (no user input).
  if (platform === "win32") {
    const viaCmd = runCommandSafe("cmd.exe", ["/d", "/s", "/c", "pnpm -v"]);
    if (viaCmd.ok && viaCmd.stdout) {
      return { ok: true, version: extractFirstLine(viaCmd.stdout) };
    }
  }

  // Fallback: when invoked via `pnpm studio:doctor`, pnpm sets npm_config_user_agent
  const uaVersion = parsePnpmVersionFromUserAgent(userAgent);
  if (uaVersion) {
    return { ok: true, version: uaVersion };
  }

  return { ok: false, version: "" };
}

export async function runDoctor(workspaceRoot: string): Promise<DoctorReport> {
  const hardware = collectHardwareSummary(workspaceRoot);
  const checks: DoctorCheck[] = [];

  // 1. Node.js
  const nodeMajor = Number.parseInt(process.versions.node.split(".")[0] ?? "0", 10);
  checks.push({
    id: "node",
    label: "Node.js",
    status: nodeMajor >= 22 ? "PASS" : "FAIL",
    detail: `v${process.versions.node} (${process.arch})`,
    ...(nodeMajor < 22 ? { fixCommand: "Install Node.js 25 (or Node 24 LTS)" } : {}),
  });

  // 2. pnpm
  const pnpmRes = detectPnpmVersion();
  checks.push({
    id: "pnpm",
    label: "pnpm",
    status: pnpmRes.ok ? "PASS" : "FAIL",
    detail: pnpmRes.ok ? pnpmRes.version : "Not found in PATH",
    ...(!pnpmRes.ok ? { fixCommand: "npm i -g pnpm@12.30.1" } : {}),
  });

  // 3. uv
  const uvRes = runCommandSafe("uv", ["--version"]);
  checks.push({
    id: "uv",
    label: "uv",
    status: uvRes.ok ? "PASS" : "FAIL",
    detail: uvRes.ok ? extractFirstLine(uvRes.stdout) : "Not found in PATH",
    ...(!uvRes.ok ? { fixCommand: "winget install --id=astral-sh.uv -e" } : {}),
  });

  // 4. Python 3.12 via uv
  if (uvRes.ok) {
    const py312 = runCommandSafe("uv", ["python", "find", "3.12"]);
    checks.push({
      id: "python312",
      label: "Python 3.12 (via uv)",
      status: py312.ok ? "PASS" : "WARN",
      detail: py312.ok ? extractFirstLine(py312.stdout) : "Python 3.12 not installed yet for uv",
      ...(!py312.ok ? { fixCommand: "uv python install 3.12" } : {}),
    });
  } else {
    checks.push({
      id: "python312",
      label: "Python 3.12 (via uv)",
      status: "FAIL",
      detail: "Cannot check without uv",
      fixCommand: "Install uv first, then run: uv python install 3.12",
    });
  }

  // 5. FFmpeg
  const ffmpegRes = runCommandSafe("ffmpeg", ["-version"]);
  checks.push({
    id: "ffmpeg",
    label: "FFmpeg",
    status: ffmpegRes.ok ? "PASS" : "FAIL",
    detail: ffmpegRes.ok ? extractFirstLine(ffmpegRes.stdout) : "Not found in PATH",
    ...(!ffmpegRes.ok ? { fixCommand: "winget install --id=Gyan.FFmpeg -e" } : {}),
  });

  // 6. ffprobe
  const ffprobeRes = runCommandSafe("ffprobe", ["-version"]);
  checks.push({
    id: "ffprobe",
    label: "ffprobe",
    status: ffprobeRes.ok ? "PASS" : "FAIL",
    detail: ffprobeRes.ok ? extractFirstLine(ffprobeRes.stdout) : "Not found in PATH",
    ...(!ffprobeRes.ok ? { fixCommand: "winget install --id=Gyan.FFmpeg -e" } : {}),
  });

  // 7. Playwright Chromium
  try {
    const { chromium } = await import("playwright");
    const execPath = chromium.executablePath();
    const exists = Boolean(execPath) && fs.existsSync(execPath);
    checks.push({
      id: "chromium",
      label: "Playwright Chromium",
      status: exists ? "PASS" : "FAIL",
      detail: exists ? execPath : `Binary not installed (expected at ${execPath || "Playwright cache"})`,
      ...(!exists ? { fixCommand: "pnpm exec playwright install chromium" } : {}),
    });
  } catch (err) {
    checks.push({
      id: "chromium",
      label: "Playwright Chromium",
      status: "FAIL",
      detail: `Playwright package not available: ${(err as Error).message}`,
      fixCommand: "pnpm install && pnpm exec playwright install chromium",
    });
  }

  // 8. Disk space
  checks.push(evaluateDiskCheck(hardware.freeDiskGb, 15));

  // 9. RAM
  checks.push({
    id: "ram",
    label: "System RAM",
    status: hardware.totalRamGb >= 8 ? "PASS" : "WARN",
    detail: `${hardware.freeRamGb} GB free / ${hardware.totalRamGb} GB total`,
  });

  // 10. Python worker venvs
  for (const workerName of ["tts", "asr"] as const) {
    const workerDir = path.join(workspaceRoot, "workers", workerName);
    const venvPython = getVenvPythonPath(workerDir);
    const exists = fs.existsSync(venvPython);
    checks.push({
      id: `worker-${workerName}`,
      label: `Python worker (${workerName})`,
      status: exists ? "PASS" : "WARN",
      detail: exists ? venvPython : "Virtual environment not synced yet",
      ...(!exists ? { fixCommand: `uv sync --directory "${path.join("workers", workerName)}"` } : {}),
    });
  }

  // 11. Workspace manifests
  const requiredFiles = [
    path.join("channels", "meo-cam", "channel.json"),
    path.join("skills", "cartoon-3d", "skill.json"),
    "AGENTS.md",
    "PLAN.md",
  ];
  const missingFiles = requiredFiles.filter((rel) => !fs.existsSync(path.join(workspaceRoot, rel)));
  checks.push({
    id: "manifests",
    label: "Core manifests & docs",
    status: missingFiles.length === 0 ? "PASS" : "FAIL",
    detail:
      missingFiles.length === 0
        ? `All ${requiredFiles.length} core files present`
        : `Missing: ${missingFiles.join(", ")}`,
  });

  const summary = {
    pass: checks.filter((c) => c.status === "PASS").length,
    warn: checks.filter((c) => c.status === "WARN").length,
    fail: checks.filter((c) => c.status === "FAIL").length,
  };

  return {
    timestamp: new Date().toISOString(),
    workspaceRoot,
    hardware,
    checks,
    summary,
  };
}

export function formatDoctorReport(report: DoctorReport): string {
  const lines: string[] = [];
  lines.push("=== Méo Cam Studio — System Doctor ===");
  lines.push(`Workspace : ${report.workspaceRoot}`);
  lines.push(`OS        : ${report.hardware.platform} ${report.hardware.release} (${report.hardware.arch})`);
  lines.push(`CPU       : ${report.hardware.cpuModel} (${report.hardware.cpuCores} logical cores)`);
  lines.push(`RAM       : ${report.hardware.freeRamGb} GB free / ${report.hardware.totalRamGb} GB total`);
  lines.push(
    `Disk      : ${report.hardware.freeDiskGb !== null ? `${report.hardware.freeDiskGb} GB free` : "unknown"}`,
  );
  lines.push(
    `GPU       : ${report.hardware.gpuAdapters.length > 0 ? report.hardware.gpuAdapters.join(" | ") : "not detected"}`,
  );
  lines.push("");
  lines.push("Checks:");
  for (const check of report.checks) {
    lines.push(`  [${check.status.padEnd(4)}] ${check.label.padEnd(24)} ${check.detail}`);
    if (check.fixCommand) {
      lines.push(`         Fix: ${check.fixCommand}`);
    }
  }
  lines.push("");
  lines.push(
    `Summary: ${report.summary.pass} PASS, ${report.summary.warn} WARN, ${report.summary.fail} FAIL`,
  );
  return lines.join("\n");
}
