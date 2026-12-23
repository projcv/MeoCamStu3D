import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..", "..");

describe("Windows PowerShell 5.1 script encoding and Python worker pins (regression)", () => {
  it("keeps all scripts/windows/*.ps1 strictly ASCII-safe so PowerShell 5.1 parses cleanly with or without BOM", () => {
    const winDir = path.join(repoRoot, "scripts", "windows");
    const ps1Files = fs.readdirSync(winDir).filter((f) => f.endsWith(".ps1"));
    expect(ps1Files.length).toBeGreaterThan(0);

    for (const file of ps1Files) {
      const buf = fs.readFileSync(path.join(winDir, file));
      const hasBom = buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
      const body = (hasBom ? buf.subarray(3) : buf).toString("utf8");
      const nonAsciiMatch = /[^\x00-\x7f]/.exec(body);
      expect(nonAsciiMatch, `${file} contains non-ASCII byte`).toBeNull();
    }
  });

  it("keeps .tmp.wav temp path in workers/tts/worker.py so soundfile recognizes WAV format", () => {
    const workerPy = fs.readFileSync(path.join(repoRoot, "workers", "tts", "worker.py"), "utf8");
    expect(workerPy).toContain("build_temp_wav_path");
    expect(workerPy).not.toContain('out_path.suffix + ".tmp"');
  });

  it("pins tokenizers==0.22.2 in workers/tts and non-yanked av==18.1.1 in workers/asr", () => {
    const ttsToml = fs.readFileSync(path.join(repoRoot, "workers", "tts", "pyproject.toml"), "utf8");
    const asrToml = fs.readFileSync(path.join(repoRoot, "workers", "asr", "pyproject.toml"), "utf8");
    expect(ttsToml).toContain('"vieneu==3.7.1"');
    expect(ttsToml).toContain('"tokenizers==0.22.2"');
    expect(asrToml).toContain('"faster-whisper==1.2.1"');
    expect(asrToml).toContain('"av==18.1.1"');
  });

  it("declares workspaces in root package.json matching pnpm-workspace.yaml so Bun and pnpm both resolve workspace:* packages", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8")) as {
      workspaces?: string[];
    };
    expect(pkg.workspaces).toEqual(["apps/*", "packages/*"]);
  });
});
