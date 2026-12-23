import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadChannels, loadSkills, parseVideoMarkdown } from "@meocam/parser";
import type { JobJson } from "@meocam/schema";
import { afterEach, describe, expect, it } from "vitest";
import {
  acquireProjectLock,
  createProjectLogger,
  inspectProjectJob,
  PipelineCancelledError,
  PROJECT_LOCK_FILE,
  ProjectLockedError,
  readJsonIfExists,
  recoverInterruptedProjects,
  runAudioPipeline,
  runJobPreflight,
  updateJobState,
  writeJsonAtomic,
  type AlignProvider,
  type TtsProvider,
} from "../src/index.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..", "..", "..");

const tmpDirs: string[] = [];

function makeTmpDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("M4 job-manager — locking, interrupted recovery, logs & preflight", () => {
  it("acquires exclusive project lock, rejects active foreign PID, and cleans up on release", () => {
    const projectDir = makeTmpDir("meocam-lock-");
    const lock = acquireProjectLock(projectDir, "test-run");
    expect(fs.existsSync(path.join(projectDir, PROJECT_LOCK_FILE))).toBe(true);
    expect(lock.recoveredFromInterrupted).toBe(false);

    // Simulate another active process (PID 1 / parent PID) holding the lock
    const otherLivePid = process.ppid > 1 ? process.ppid : 1;
    if (otherLivePid !== process.pid) {
      writeJsonAtomic(path.join(projectDir, PROJECT_LOCK_FILE), {
        pid: otherLivePid,
        startedAt: new Date().toISOString(),
        command: "other-build",
        hostname: os.hostname(),
      });
      expect(() => acquireProjectLock(projectDir, "second-run")).toThrow(ProjectLockedError);
      // Restore our PID so release() cleans up properly
      writeJsonAtomic(path.join(projectDir, PROJECT_LOCK_FILE), {
        pid: process.pid,
        startedAt: new Date().toISOString(),
        command: "test-run",
        hostname: os.hostname(),
      });
    }

    lock.release();
    expect(fs.existsSync(path.join(projectDir, PROJECT_LOCK_FILE))).toBe(false);
  });

  it("clears stale lock from dead PID and marks stale running job as interrupted", () => {
    const projectsRoot = makeTmpDir("meocam-projects-");
    const crashedDir = path.join(projectsRoot, "crashed-video");
    const doneDir = path.join(projectsRoot, "done-video");
    fs.mkdirSync(crashedDir, { recursive: true });
    fs.mkdirSync(doneDir, { recursive: true });

    writeJsonAtomic(path.join(crashedDir, PROJECT_LOCK_FILE), {
      pid: 99999999, // dead PID
      startedAt: "2026-01-01T00:00:00.000Z",
      command: "studio:build",
      hostname: "test-host",
    });
    updateJobState(crashedDir, "rendering");
    updateJobState(doneDir, "done");

    const reports = recoverInterruptedProjects(projectsRoot);
    expect(reports).toHaveLength(2);

    const crashed = reports.find((r) => r.projectDir === crashedDir)!;
    expect(crashed.state).toBe("interrupted");
    expect(crashed.staleLockCleared).toBe(true);
    expect(crashed.recoveredToInterrupted).toBe(true);
    expect(crashed.lockActive).toBe(false);
    expect(fs.existsSync(path.join(crashedDir, PROJECT_LOCK_FILE))).toBe(false);

    const crashedJob = readJsonIfExists<JobJson>(path.join(crashedDir, "job.json"));
    expect(crashedJob?.state).toBe("interrupted");

    const done = reports.find((r) => r.projectDir === doneDir)!;
    expect(done.state).toBe("done");
    expect(done.recoveredToInterrupted).toBe(false);
  });

  it("writes crash-safe timestamped logs to projects/<slug>/logs/", () => {
    const projectDir = makeTmpDir("meocam-logs-");
    const echoed: string[] = [];
    const logger = createProjectLogger(projectDir, {
      prefix: "build",
      onLog: (m) => echoed.push(m),
    });

    logger.log("step 1 ok");
    logger.log("step 2 ok");

    expect(echoed).toEqual(["step 1 ok", "step 2 ok"]);
    expect(fs.existsSync(logger.logFilePath)).toBe(true);
    expect(path.dirname(logger.logFilePath)).toBe(path.join(projectDir, "logs"));
    const content = fs.readFileSync(logger.logFilePath, "utf8");
    expect(content).toContain("step 1 ok");
    expect(content).toContain("step 2 ok");
  });

  it("warns on skillVersion mismatch without rewriting and enforces disk preflight threshold", () => {
    const projectDir = makeTmpDir("meocam-preflight-");
    const skills = loadSkills(path.join(repoRoot, "skills"));
    const channels = loadChannels(path.join(repoRoot, "channels"));

    const md = `---
title: Kiểm tra preflight
skill: cartoon-3d
skillVersion: 0.9.0
channel: meo-cam
voices:
  meo: PLACEHOLDER_OWNER_LOCAL_VOICE
---

## Cảnh 1
scene: bedroom
camera: wide
actor: meo | center | idle | calm

> meo: Xin chào buổi sáng!
`;
    const parsed = parseVideoMarkdown(md, { skills, channels });
    expect(parsed.ok).toBe(true);
    expect(parsed.bundle).not.toBeNull();

    const okCheck = runJobPreflight({
      projectDir,
      bundle: parsed.bundle!,
      installedSkills: skills,
      minDiskErrorMb: 1,
      minDiskWarnMb: 2,
    });
    expect(okCheck.ok).toBe(true);
    expect(okCheck.warnings.some((w) => w.includes("skillVersion '0.9.0'"))).toBe(true);
    // skillVersion is NEVER silently rewritten
    expect(parsed.bundle!.project.skillVersion).toBe("0.9.0");

    // Verify absurdly high disk requirement produces a clean preflight error
    if (okCheck.freeDiskMb !== null) {
      const failCheck = runJobPreflight({
        projectDir,
        bundle: parsed.bundle!,
        installedSkills: skills,
        minDiskErrorMb: okCheck.freeDiskMb + 50_000,
      });
      expect(failCheck.ok).toBe(false);
      expect(failCheck.errors.some((e) => e.includes("Insufficient free disk space"))).toBe(true);
    }
  });

  it("cancels runAudioPipeline mid-voicing via AbortSignal, marks job cancelled, and preserves cached takes on resume", async () => {
    const projectDir = makeTmpDir("meocam-audio-cancel-");
    const examplePath = path.join(repoRoot, "skills", "cartoon-3d", "examples", "meo-va-ban-30s.md");
    const abortController = new AbortController();
    let synthCount = 0;

    const fakeTts: TtsProvider = {
      name: "test-tts",
      modelVersion: "test-tts-v1",
      async listVoices() {
        return [{ id: "v1", description: "Test voice" }];
      },
      async synthesizeLine(req) {
        synthCount += 1;
        fs.mkdirSync(path.dirname(req.outputPath), { recursive: true });
        execFileSync(
          "ffmpeg",
          [
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=340:sample_rate=48000:duration=1.6",
            "-af",
            "volume=0.2",
            "-ac",
            "1",
            "-ar",
            "48000",
            "-c:a",
            "pcm_s16le",
            req.outputPath,
          ],
          { stdio: ["ignore", "pipe", "pipe"] },
        );
        // Cancel right after synthesizing line 2
        if (synthCount === 2) {
          abortController.abort();
        }
        return {
          outputPath: req.outputPath,
          voice: req.voice ?? "v1",
          elapsedSec: 0.01,
          metrics: {
            durationSec: 1.6,
            sampleRate: 48000,
            channels: 1,
            sampleWidth: 2,
            rms: 0.14,
            peak: 0.22,
            isSilent: false,
            isClipped: false,
          },
        };
      },
      async dispose() {
        return undefined;
      },
    };

    const fakeAlign: AlignProvider = {
      name: "test-align",
      modelVersion: "test-align-v1",
      async transcribeLine(req) {
        const words = (req.expectedSpokenText ?? "").trim().split(/\s+/).filter(Boolean);
        const step = 1.6 / Math.max(1, words.length);
        return {
          audioPath: req.audioPath,
          language: "vi",
          durationSec: 1.6,
          elapsedSec: 0.01,
          words: words.map((w, idx) => ({
            word: w,
            start: Number((idx * step).toFixed(4)),
            end: Number(((idx + 1) * step).toFixed(4)),
            probability: 0.99,
          })),
        };
      },
      async dispose() {
        return undefined;
      },
    };

    await expect(
      runAudioPipeline({
        workspaceRoot: repoRoot,
        sourceMarkdownPath: examplePath,
        projectDir,
        ttsProvider: fakeTts,
        alignProvider: fakeAlign,
        signal: abortController.signal,
      }),
    ).rejects.toBeInstanceOf(PipelineCancelledError);

    const status = inspectProjectJob(projectDir);
    expect(status.state).toBe("cancelled");
    expect(status.cachedAudioLines).toBe(2);
    expect(status.resumable).toBe(true);

    // Resume without abort -> first 2 lines must be cache hits, only remaining 5 synthesized
    const resumed = await runAudioPipeline({
      workspaceRoot: repoRoot,
      sourceMarkdownPath: examplePath,
      projectDir,
      ttsProvider: fakeTts,
      alignProvider: fakeAlign,
    });
    expect(resumed.cachedLines).toEqual(["l1", "l2"]);
    expect(resumed.synthesizedLines).toHaveLength(5);
  });
});
