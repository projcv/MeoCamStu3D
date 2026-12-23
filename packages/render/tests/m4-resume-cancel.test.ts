import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  inspectProjectJob,
  PROJECT_LOCK_FILE,
  readJsonIfExists,
  updateJobState,
  writeJsonAtomic,
} from "@meocam/pipeline";
import type { JobJson } from "@meocam/schema";
import { afterEach, describe, expect, it } from "vitest";
import {
  computeChunkRanges,
  createSyntheticAudioProviders,
  encodeFramesToMp4,
  frameFileName,
  RenderCancelledError,
  runProjectBuild,
  verifyRenderedMp4,
  type ChunkManifest,
  type RenderEngine,
  type RenderProjectInput,
  type RenderStillsOptions,
  type RenderStillsResult,
  type RenderVideoOptions,
  type RenderVideoResult,
  type StillFrameRequest,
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

/**
 * Generates one real PNG template of exact project size via FFmpeg once,
 * then writes real chunked PNG frames + real chunks.json + real FFmpeg MP4 + real ffprobe QA.
 * Used to test full M4 cancel, kill-recovery, and chunk-resume behavior without Playwright Chromium.
 */
class FastChunkRenderEngine implements RenderEngine {
  readonly name = "fast-chunk-test";
  private templatePng: Buffer | null = null;
  stillsCalls = 0;

  private getTemplatePng(width: number, height: number): Buffer {
    if (this.templatePng) return this.templatePng;
    const tmpDir = makeTmpDir("meocam-png-tpl-");
    const pngPath = path.join(tmpDir, "frame.png");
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
        `color=c=0xF5D0A9:s=${width}x${height}:d=0.1`,
        "-frames:v",
        "1",
        pngPath,
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    this.templatePng = fs.readFileSync(pngPath);
    return this.templatePng;
  }

  async stills(
    project: RenderProjectInput,
    frames: StillFrameRequest[],
    opts: RenderStillsOptions = {},
  ): Promise<RenderStillsResult> {
    this.stillsCalls += 1;
    const stillsDir = opts.outDir ?? path.join(project.projectDir, "stills");
    fs.mkdirSync(stillsDir, { recursive: true });
    const png = this.getTemplatePng(project.width, project.height);
    const sha = crypto.createHash("sha256").update(png).digest("hex");

    const entries = frames.map((req) => {
      if (opts.signal?.aborted) throw new RenderCancelledError();
      const filePath = path.join(stillsDir, req.fileName);
      fs.writeFileSync(filePath, png);
      return {
        frame: req.frame,
        shotId: req.shotId,
        filePath,
        sha256: sha,
        qa: {
          ok: true,
          frame: req.frame,
          timeSec: req.frame / project.fps,
          shotId: req.shotId ?? "s1",
          sceneId: "bedroom",
          cameraId: "wide",
          camera: { cameraId: "wide", angleId: "front", wallPenetration: false },
          actors: [],
          anchorChecks: [],
          caption: { active: false, lineId: null, overlapsFace: false, band: "bottom", rows: [] },
        },
      };
    });

    return {
      ok: true,
      stillsDir,
      usesHardwareGpu: true,
      glVendor: "TestVendor",
      glRenderer: "TestRenderer",
      stills: entries,
    };
  }

  async render(
    project: RenderProjectInput,
    opts: RenderVideoOptions = {},
  ): Promise<RenderVideoResult> {
    const totalFrames = Math.max(1, project.wordsJson.totalFrames);
    const chunkSize = opts.chunkSize ?? 300;
    const resume = opts.resume ?? true;
    const outMp4Path = opts.outMp4Path ?? path.join(project.projectDir, "out.mp4");
    const renderDir = path.join(project.projectDir, "render");
    const framesDir = path.join(renderDir, "frames");
    const manifestPath = path.join(renderDir, "chunks.json");
    const qaReportPath = path.join(renderDir, "qa-report.json");
    fs.mkdirSync(framesDir, { recursive: true });

    updateJobState(project.projectDir, "rendering");

    const inputHash = crypto
      .createHash("sha256")
      .update(JSON.stringify({ w: project.width, h: project.height, fps: project.fps, tf: totalFrames }))
      .digest("hex");
    const ranges = computeChunkRanges(totalFrames, chunkSize);

    let manifest = readJsonIfExists<ChunkManifest>(manifestPath);
    if (
      !resume ||
      !manifest ||
      manifest.inputHash !== inputHash ||
      manifest.totalFrames !== totalFrames ||
      manifest.chunkSize !== chunkSize
    ) {
      manifest = {
        version: 1,
        inputHash,
        width: project.width,
        height: project.height,
        fps: project.fps,
        totalFrames,
        chunkSize,
        completedChunks: [],
        updatedAt: new Date().toISOString(),
      };
      writeJsonAtomic(manifestPath, manifest);
    }

    const completedSet = new Set<number>(manifest.completedChunks);
    const png = this.getTemplatePng(project.width, project.height);
    let chunksRendered = 0;
    let chunksReused = 0;

    try {
      for (const range of ranges) {
        if (opts.signal?.aborted) {
          throw new RenderCancelledError();
        }
        if (completedSet.has(range.index)) {
          chunksReused += 1;
          continue;
        }
        for (let f = range.startFrame; f < range.endFrame; f += 1) {
          fs.writeFileSync(path.join(framesDir, frameFileName(f)), png);
        }
        completedSet.add(range.index);
        chunksRendered += 1;
        manifest.completedChunks = Array.from(completedSet).sort((a, b) => a - b);
        manifest.updatedAt = new Date().toISOString();
        writeJsonAtomic(manifestPath, manifest);
        opts.onChunkComplete?.(range.index, ranges.length);
      }

      if (opts.signal?.aborted) {
        throw new RenderCancelledError();
      }

      encodeFramesToMp4({
        framesDir,
        audioPath: project.mixWavPath,
        fps: project.fps,
        width: project.width,
        height: project.height,
        outMp4Path,
        crf: 28,
      });

      const videoQa = verifyRenderedMp4({
        mp4Path: outMp4Path,
        expectedWidth: project.width,
        expectedHeight: project.height,
        expectedFps: project.fps,
        expectedFrames: totalFrames,
      });

      const hash = crypto.createHash("sha256").update(png).digest("hex");
      const result: RenderVideoResult = {
        ok: videoQa.ok,
        engine: this.name,
        outMp4Path,
        framesDir,
        qaReportPath,
        width: project.width,
        height: project.height,
        fps: project.fps,
        totalFrames,
        chunkSize,
        totalChunks: ranges.length,
        chunksRendered,
        chunksReused,
        usesHardwareGpu: true,
        glVendor: "TestVendor",
        glRenderer: "TestRenderer",
        captureElapsedSec: 0.1,
        encodeElapsedSec: 0.2,
        totalElapsedSec: 0.3,
        captureFps: 100,
        deterministicCheck: { frame: 0, hashA: hash, hashB: hash, match: true },
        videoQa,
        section7Qa: {
          ok: true,
          inspectedFrames: totalFrames,
          failedFrames: 0,
          wallPenetrations: 0,
          captionFaceOverlaps: 0,
          actorGeometryFailures: 0,
          protrudingEyeMeshesDetected: 0,
          anchorFailures: 0,
          sampleFailures: [],
        },
      };

      writeJsonAtomic(qaReportPath, result);
      updateJobState(project.projectDir, result.ok ? "done" : "failed", null);
      return result;
    } catch (err) {
      if (err instanceof RenderCancelledError) {
        updateJobState(project.projectDir, "cancelled", null);
        throw err;
      }
      throw err;
    }
  }
}

describe("M4 end-to-end build pipeline — no API key, cancel, crash recovery & resume", () => {
  it("cancels mid-render after chunk 0 without API key, then resumes reusing audio cache, stills & chunk 0 to produce valid MP4", async () => {
    const prevKey = process.env["GEMINI_API_KEY"];
    delete process.env["GEMINI_API_KEY"];

    try {
      const workDir = makeTmpDir("meocam-m4-cancel-");
      const scriptPath = path.join(workDir, "short.md");
      fs.writeFileSync(
        scriptPath,
        `---
title: Méo Cam test M4 resume
skill: cartoon-3d
skillVersion: 1.0.0
channel: meo-cam
voices:
  meo: PLACEHOLDER_OWNER_LOCAL_VOICE
  ban: PLACEHOLDER_OWNER_LOCAL_VOICE
---

## Cảnh 1
scene: bedroom
camera: wide
actor: meo | left | wave | happy
actor: ban | right | idle | calm

> meo: Chào buổi sáng Bạn Nhỏ, hôm nay chạy thử resume nhé!

## Cảnh 2
camera: medium
actor: ban | center | jump | surprised

> ban: Tuyệt vời luôn, cắt giữa chừng rồi chạy lại vẫn xong video!
`,
        "utf8",
      );

      const projectDir = path.join(workDir, "project");
      const engine = new FastChunkRenderEngine();
      const fakeAudio = createSyntheticAudioProviders();
      const abortController = new AbortController();

      // Run #1: cancel immediately after chunk 0 commits (chunkSize=35 guarantees >= 3 chunks)
      const run1 = await runProjectBuild({
        workspaceRoot: repoRoot,
        sourceMarkdownPath: scriptPath,
        projectDir,
        chunkSize: 35,
        resume: true,
        ttsProvider: fakeAudio.ttsProvider,
        alignProvider: fakeAudio.alignProvider,
        renderEngine: engine,
        signal: abortController.signal,
        onChunkComplete: (chunkIndex) => {
          if (chunkIndex === 0) {
            abortController.abort();
          }
        },
      });

      expect(run1.cancelled).toBe(true);
      expect(run1.ok).toBe(false);
      expect(run1.audio?.synthesizedLines).toBe(2);
      expect(run1.stills?.reused).toBe(false);
      expect(fs.existsSync(run1.logFilePath)).toBe(true);
      expect(fs.existsSync(path.join(projectDir, PROJECT_LOCK_FILE))).toBe(false);

      const midStatus = inspectProjectJob(projectDir);
      expect(midStatus.state).toBe("cancelled");
      expect(midStatus.completedChunks).toBe(1);
      expect(midStatus.resumable).toBe(true);

      // Run #2: resume -> 0 TTS synthesized, stills reused, chunk 0 reused, valid MP4 produced!
      const run2 = await runProjectBuild({
        workspaceRoot: repoRoot,
        sourceMarkdownPath: scriptPath,
        projectDir,
        chunkSize: 35,
        resume: true,
        ttsProvider: fakeAudio.ttsProvider,
        alignProvider: fakeAudio.alignProvider,
        renderEngine: engine,
      });

      expect(run2.ok).toBe(true);
      expect(run2.cancelled).toBe(false);
      expect(run2.resumed).toBe(true);
      expect(run2.previousJobState).toBe("cancelled");
      expect(run2.audio?.synthesizedLines).toBe(0);
      expect(run2.audio?.cachedLines).toBe(2);
      expect(run2.stills?.reused).toBe(true);
      expect(engine.stillsCalls).toBe(1);
      expect(run2.render?.chunksReused).toBe(1);
      expect(run2.render?.chunksRendered).toBe((run2.render?.totalChunks ?? 1) - 1);
      expect(run2.render?.videoQa.ok).toBe(true);
      expect(fs.existsSync(path.join(projectDir, "out.mp4"))).toBe(true);

      const finalJob = readJsonIfExists<JobJson>(path.join(projectDir, "job.json"));
      expect(finalJob?.state).toBe("done");
    } finally {
      if (prevKey !== undefined) {
        process.env["GEMINI_API_KEY"] = prevKey;
      }
    }
  }, 30_000);

  it("recovers from a hard-killed process (stale PID lock + rendering job.json) and completes video from chunk cache", async () => {
    const workDir = makeTmpDir("meocam-m4-kill-");
    const scriptPath = path.join(workDir, "kill-test.md");
    fs.writeFileSync(
      scriptPath,
      `---
title: Méo Cam test kill recovery
skill: cartoon-3d
skillVersion: 1.0.0
channel: meo-cam
voices:
  meo: PLACEHOLDER_OWNER_LOCAL_VOICE
---

## Cảnh 1
scene: bedroom
camera: wide
actor: meo | center | talk | happy

> meo: Tắt ngang giữa chừng rồi bật lại vẫn ghép xong video mượt mà!
`,
      "utf8",
    );

    const projectDir = path.join(workDir, "project");
    const engine = new FastChunkRenderEngine();
    const fakeAudio = createSyntheticAudioProviders();
    const abortController = new AbortController();

    // Run until chunk 0 is on disk, then simulate a hard SIGKILL crash state
    await runProjectBuild({
      workspaceRoot: repoRoot,
      sourceMarkdownPath: scriptPath,
      projectDir,
      chunkSize: 30,
      skipStills: true,
      ttsProvider: fakeAudio.ttsProvider,
      alignProvider: fakeAudio.alignProvider,
      renderEngine: engine,
      signal: abortController.signal,
      onChunkComplete: (idx) => {
        if (idx === 0) abortController.abort();
      },
    });

    // Overwrite state to mimic SIGKILL / terminal closed mid-render
    updateJobState(projectDir, "rendering");
    writeJsonAtomic(path.join(projectDir, PROJECT_LOCK_FILE), {
      pid: 99999998,
      startedAt: "2026-01-01T00:00:00.000Z",
      command: "studio:build",
      hostname: "crashed-box",
    });

    // Restarting build automatically clears stale lock, marks interrupted, and resumes!
    const recovered = await runProjectBuild({
      workspaceRoot: repoRoot,
      sourceMarkdownPath: scriptPath,
      projectDir,
      chunkSize: 30,
      skipStills: true,
      ttsProvider: fakeAudio.ttsProvider,
      alignProvider: fakeAudio.alignProvider,
      renderEngine: engine,
    });

    expect(recovered.ok).toBe(true);
    expect(recovered.staleLockCleared).toBe(true);
    expect(recovered.recoveredFromInterrupted).toBe(true);
    expect(recovered.resumed).toBe(true);
    expect(recovered.audio?.synthesizedLines).toBe(0);
    expect(recovered.audio?.cachedLines).toBe(1);
    expect(recovered.render?.chunksReused).toBe(1);
    expect(recovered.render?.videoQa.ok).toBe(true);
  }, 30_000);
});
