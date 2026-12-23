import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  evaluateDiskCheck,
  extractFirstLine,
  formatDoctorReport,
  getVenvPythonPath,
  parsePnpmVersionFromUserAgent,
  type DoctorReport,
} from "./doctor-core.ts";

describe("doctor-core helpers", () => {
  it("parses pnpm version from npm_config_user_agent fallback", () => {
    expect(parsePnpmVersionFromUserAgent("pnpm/12.30.1 npm/? node/v25.0.0 win32 x64")).toBe("12.30.1");
    expect(parsePnpmVersionFromUserAgent("npm/11.0.0 node/v25.0.0")).toBeNull();
    expect(parsePnpmVersionFromUserAgent(undefined)).toBeNull();
  });

  it("extracts the first non-empty trimmed line", () => {
    expect(extractFirstLine("\n  ffmpeg version 7.1 \r\n second line")).toBe("ffmpeg version 7.1");
    expect(extractFirstLine("   \n\r\n")).toBe("");
  });

  it("evaluates free disk space thresholds", () => {
    expect(evaluateDiskCheck(142.5, 15).status).toBe("PASS");
    expect(evaluateDiskCheck(8.2, 15).status).toBe("FAIL");
    expect(evaluateDiskCheck(8.2, 15).fixCommand).toBeTruthy();
    expect(evaluateDiskCheck(null, 15).status).toBe("WARN");
  });

  it("computes cross-platform venv python paths without hard-coded separators", () => {
    const base = path.join("repo with spaces", "workers", "tts");
    expect(getVenvPythonPath(base, "win32")).toBe(path.join(base, ".venv", "Scripts", "python.exe"));
    expect(getVenvPythonPath(base, "linux")).toBe(path.join(base, ".venv", "bin", "python"));
  });

  it("formats a human-readable report including fix commands", () => {
    const sample: DoctorReport = {
      timestamp: "2026-12-23T00:00:00.000Z",
      workspaceRoot: "C:\\Méo Cam Studio",
      hardware: {
        platform: "win32",
        release: "10.0.22631",
        arch: "x64",
        cpuModel: "Intel Core i5-13420H",
        cpuCores: 12,
        totalRamGb: 32,
        freeRamGb: 20,
        freeDiskGb: 142,
        gpuAdapters: ["Intel(R) UHD Graphics"],
      },
      checks: [
        { id: "node", label: "Node.js", status: "PASS", detail: "v25.0.0" },
        { id: "ffmpeg", label: "FFmpeg", status: "FAIL", detail: "Not found", fixCommand: "winget install Gyan.FFmpeg" },
      ],
      summary: { pass: 1, warn: 0, fail: 1 },
    };

    const formatted = formatDoctorReport(sample);
    expect(formatted).toContain("Intel Core i5-13420H");
    expect(formatted).toContain("Intel(R) UHD Graphics");
    expect(formatted).toContain("Fix: winget install Gyan.FFmpeg");
    expect(formatted).toContain("1 PASS, 0 WARN, 1 FAIL");
  });
});
