import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import type { WordsJson } from "@meocam/schema";
import {
  computeRemotionSkillHash,
  createRealRemotionDriver,
  createRenderEngineForSkill,
  frameFileName,
  PlaywrightRenderEngine,
  RemotionRenderEngine,
  RenderCancelledError,
  resolveRemotionEntryPoint,
  type RemotionRenderDriver,
  type RenderProjectInput,
} from "../src/index.ts";

const WORKSPACE_ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

/**
 * Generates a valid deterministic solid-color RGB PNG buffer (pure Node zlib, zero external deps).
 */
function createDeterministicPng(width: number, height: number, frame: number): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  function crc32(buf: Buffer): number {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i += 1) {
      crc ^= buf[i]!;
      for (let j = 0; j < 8; j += 1) {
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function makeChunk(type: string, data: Buffer): Buffer {
    const typeBuf = Buffer.from(type, "ascii");
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length, 0);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;

  // Use bright deterministic non-black colors so FFmpeg blackdetect sees 0 black dropouts
  const r = 220;
  const g = 110 + ((frame * 3) % 100);
  const b = 55 + ((frame * 5) % 120);
  const rowLen = 1 + width * 3;
  const raw = Buffer.alloc(rowLen * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * rowLen;
    raw[rowStart] = 0;
    for (let x = 0; x < width; x += 1) {
      raw[rowStart + 1 + x * 3] = r;
      raw[rowStart + 1 + x * 3 + 1] = g;
      raw[rowStart + 1 + x * 3 + 2] = b;
    }
  }

  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    signature,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", idat),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
}

function createSilentTestWav(wavPath: string, durationSec: number): void {
  fs.mkdirSync(path.dirname(wavPath), { recursive: true });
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
      `sine=frequency=440:sample_rate=48000:duration=${durationSec}`,
      "-af",
      "volume=0.15",
      "-ac",
      "1",
      "-ar",
      "48000",
      "-c:a",
      "pcm_s16le",
      wavPath,
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
}

function createFakeRemotionDriver(width: number, height: number): RemotionRenderDriver {
  return {
    glVendor: "TestRemotion",
    glRenderer: "TestRemotionDriver",
    usesHardwareGpu: true,
    async bundleProject({ outDir }) {
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(path.join(outDir, "index.html"), "<html></html>", "utf8");
      return outDir;
    },
    async selectComposition({ compositionId, inputProps }) {
      const wordsJson = inputProps["wordsJson"] as WordsJson;
      return {
        id: compositionId,
        width: Number(inputProps["width"] ?? width),
        height: Number(inputProps["height"] ?? height),
        fps: Number(inputProps["fps"] ?? 30),
        durationInFrames: Math.max(1, wordsJson.totalFrames),
      };
    },
    async renderStillFrame({ frame, outputPath, signal }) {
      if (signal?.aborted) throw new RenderCancelledError();
      const buf = createDeterministicPng(width, height, frame);
      fs.mkdirSync(path.dirname(outputPath), { recursive: true });
      fs.writeFileSync(outputPath, buf);
      return buf;
    },
    async renderFrameRange({ startFrame, endFrameInclusive, framesDir, signal, onFrameWritten }) {
      for (let f = startFrame; f <= endFrameInclusive; f += 1) {
        if (signal?.aborted) throw new RenderCancelledError();
        const buf = createDeterministicPng(width, height, f);
        fs.writeFileSync(path.join(framesDir, frameFileName(f)), buf);
        onFrameWritten(f);
      }
    },
  };
}

function makeSampleProjectInput(projectDir: string, width = 180, height = 320, totalFrames = 60): RenderProjectInput {
  const fps = 30;
  const durationSec = totalFrames / fps;
  const mixWavPath = path.join(projectDir, "audio", "mix.wav");
  createSilentTestWav(mixWavPath, durationSec);

  const wordsJson: WordsJson = {
    schemaVersion: 1,
    fps,
    pauseSec: 0.25,
    totalDurationSec: durationSec,
    totalFrames,
    words: [],
    shots: [
      {
        id: "s1",
        title: "Ngủ đủ 8 giờ tăng 35% hiệu suất",
        scene: "kpi_card",
        camera: "wide",
        actors: [{ id: "chart", slot: "center", action: "countup", emotion: "surprised" }],
        startSec: 0,
        endSec: durationSec / 2,
        durationSec: durationSec / 2,
        startFrame: 0,
        endFrame: Math.floor(totalFrames / 2),
        events: [],
      },
      {
        id: "s2",
        title: "So sánh điểm nhớ bài theo số giờ ngủ",
        scene: "bar_chart",
        camera: "medium",
        actors: [{ id: "chart", slot: "center", action: "highlight", emotion: "calm" }],
        startSec: durationSec / 2,
        endSec: durationSec,
        durationSec: durationSec / 2,
        startFrame: Math.floor(totalFrames / 2),
        endFrame: totalFrames,
        events: [],
      },
    ],
    lines: [],
  };

  return {
    workspaceRoot: WORKSPACE_ROOT,
    projectDir,
    skillId: "motion-graphic",
    channelId: "meo-cam",
    width,
    height,
    fps,
    wordsJson,
    mixWavPath,
  };
}

describe("M8 Remotion RenderEngine Adapter", () => {
  it("dispatches RemotionRenderEngine for engine='remotion' and PlaywrightRenderEngine otherwise", () => {
    const remotionEngine = createRenderEngineForSkill("remotion");
    expect(remotionEngine).toBeInstanceOf(RemotionRenderEngine);
    expect(remotionEngine.name).toBe("remotion");

    const playwrightEngine = createRenderEngineForSkill("playwright");
    expect(playwrightEngine).toBeInstanceOf(PlaywrightRenderEngine);
    expect(playwrightEngine.name).toBe("playwright");
  });

  it("resolves motion-graphic Remotion entry point and computes a stable source hash", () => {
    const entry = resolveRemotionEntryPoint(WORKSPACE_ROOT, "motion-graphic");
    expect(entry.endsWith(path.join("skills", "motion-graphic", "remotion", "index.tsx"))).toBe(true);
    expect(fs.existsSync(entry)).toBe(true);

    const hashA = computeRemotionSkillHash(path.dirname(entry));
    const hashB = computeRemotionSkillHash(path.dirname(entry));
    expect(hashA).toMatch(/^[a-f0-9]{16}$/);
    expect(hashA).toBe(hashB);
  });

  it("renders stills, supports mid-render cancel + chunked resume, and encodes QA-passing MP4", async () => {
    const projectDir = makeTempDir("meocam-m8-remotion-");
    const project = makeSampleProjectInput(projectDir, 180, 320, 60);
    const engine = new RemotionRenderEngine({
      driver: createFakeRemotionDriver(180, 320),
    });

    // 1. Stills render
    const stillsRes = await engine.stills(project, [
      { frame: 10, shotId: "s1", fileName: "shot-s1.png" },
      { frame: 40, shotId: "s2", fileName: "shot-s2.png" },
    ]);
    expect(stillsRes.ok).toBe(true);
    expect(stillsRes.stills).toHaveLength(2);
    expect(fs.existsSync(stillsRes.stills[0]!.filePath)).toBe(true);

    // 2. Render with cancel right after chunk 1 completes (chunkSize = 30 -> 2 chunks total)
    const ac = new AbortController();
    await expect(
      engine.render(project, {
        chunkSize: 30,
        resume: true,
        signal: ac.signal,
        onChunkComplete: (chunkIdx) => {
          if (chunkIdx === 0) {
            ac.abort();
          }
        },
      }),
    ).rejects.toBeInstanceOf(RenderCancelledError);

    // 3. Resume render -> reuses chunk 0, renders only chunk 1, encodes MP4, passes ffprobe QA
    const resumed = await engine.render(project, {
      chunkSize: 30,
      resume: true,
    });
    expect(resumed.ok).toBe(true);
    expect(resumed.engine).toBe("remotion");
    expect(resumed.chunksReused).toBe(1);
    expect(resumed.chunksRendered).toBe(1);
    expect(resumed.deterministicCheck.match).toBe(true);
    expect(resumed.videoQa.ok).toBe(true);
    expect(resumed.videoQa.width).toBe(180);
    expect(resumed.videoQa.height).toBe(320);
    expect(resumed.videoQa.fps).toBe(30);
    expect(resumed.videoQa.avDriftSec).toBeLessThanOrEqual(0.05);
    expect(fs.existsSync(resumed.outMp4Path)).toBe(true);
  }, 30_000);

  it("bundles skills/motion-graphic/remotion/index.tsx via real @remotion/bundler", async () => {
    const outDir = makeTempDir("meocam-m8-bundle-");
    const entryPoint = resolveRemotionEntryPoint(WORKSPACE_ROOT, "motion-graphic");
    const driver = createRealRemotionDriver();

    const serveUrl = await driver.bundleProject({
      entryPoint,
      outDir,
      onLog: () => undefined,
    });

    expect(fs.existsSync(path.join(serveUrl, "index.html"))).toBe(true);
    expect(fs.existsSync(path.join(serveUrl, "bundle.js"))).toBe(true);
  }, 60_000);
});
