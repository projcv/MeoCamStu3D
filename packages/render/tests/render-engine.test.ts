import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  PLAYWRIGHT_LAUNCH_ARGS,
  PlaywrightRenderEngine,
  RenderCancelledError,
  computeChunkRanges,
  encodeFramesToMp4,
  frameFileName,
  verifyRenderedMp4,
} from "../src/index.ts";

describe("packages/render — chunking, FFmpeg encoding, ffprobe QA & cancellation", () => {
  it("passes --use-gl=angle to Chromium so Windows uses hardware WebGL instead of SwiftShader (regression)", () => {
    expect(PLAYWRIGHT_LAUNCH_ARGS).toContain("--use-gl=angle");
    expect(PLAYWRIGHT_LAUNCH_ARGS).toContain("--enable-webgl");
    expect(PLAYWRIGHT_LAUNCH_ARGS).toContain("--ignore-gpu-blocklist");
  });

  it("computes exact 300-frame chunk boundaries and zero-padded filenames", () => {
    expect(computeChunkRanges(900, 300)).toEqual([
      { index: 0, startFrame: 0, endFrame: 300 },
      { index: 1, startFrame: 300, endFrame: 600 },
      { index: 2, startFrame: 600, endFrame: 900 },
    ]);
    expect(computeChunkRanges(650, 300)).toEqual([
      { index: 0, startFrame: 0, endFrame: 300 },
      { index: 1, startFrame: 300, endFrame: 600 },
      { index: 2, startFrame: 600, endFrame: 650 },
    ]);
    expect(frameFileName(0)).toBe("frame_000000.png");
    expect(frameFileName(42)).toBe("frame_000042.png");
  });

  it("encodes real PNG frames + 48 kHz WAV into H.264 yuv420p MP4 and passes ffprobe Video QA", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "meocam-render-test-"));
    try {
      const framesDir = path.join(tmpDir, "frames");
      fs.mkdirSync(framesDir, { recursive: true });
      const audioPath = path.join(tmpDir, "mix.wav");
      const outMp4Path = path.join(tmpDir, "out.mp4");

      const width = 360;
      const height = 640;
      const fps = 30;
      const durationSec = 2;
      const totalFrames = fps * durationSec;

      // Generate 60 colorful non-black PNG frames via FFmpeg testsrc2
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
          `testsrc2=size=${width}x${height}:rate=${fps}:duration=${durationSec}`,
          "-start_number",
          "0",
          path.join(framesDir, "frame_%06d.png"),
        ],
        { stdio: ["ignore", "pipe", "pipe"] },
      );

      // Generate matching 2.0s 48 kHz stereo WAV audio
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
          "-ac",
          "2",
          "-ar",
          "48000",
          "-c:a",
          "pcm_s16le",
          audioPath,
        ],
        { stdio: ["ignore", "pipe", "pipe"] },
      );

      encodeFramesToMp4({
        framesDir,
        audioPath,
        fps,
        width,
        height,
        outMp4Path,
      });

      expect(fs.existsSync(outMp4Path)).toBe(true);
      expect(fs.existsSync(path.join(tmpDir, "out.tmp.mp4"))).toBe(false);

      const qa = verifyRenderedMp4({
        mp4Path: outMp4Path,
        expectedWidth: width,
        expectedHeight: height,
        expectedFps: fps,
        expectedFrames: totalFrames,
      });

      expect(qa.issues).toEqual([]);
      expect(qa.ok).toBe(true);
      expect(qa.width).toBe(width);
      expect(qa.height).toBe(height);
      expect(qa.pixFmt).toBe("yuv420p");
      expect(qa.hasAudio).toBe(true);
      expect(qa.audioSampleRate).toBe(48000);
      expect(qa.avDriftSec).toBeLessThanOrEqual(0.06);
      expect(qa.blackDropouts).toBe(0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 25_000);

  it("aborts immediately with RenderCancelledError when AbortSignal is already aborted", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "meocam-cancel-test-"));
    try {
      const controller = new AbortController();
      controller.abort();

      const engine = new PlaywrightRenderEngine();
      await expect(
        engine.render(
          {
            workspaceRoot: tmpDir,
            projectDir: tmpDir,
            skillId: "cartoon-3d",
            channelId: "meo-cam",
            width: 1080,
            height: 1920,
            fps: 30,
            mixWavPath: path.join(tmpDir, "mix.wav"),
            wordsJson: {
              schemaVersion: 1,
              fps: 30,
              pauseSec: 0.3,
              totalDurationSec: 1,
              totalFrames: 30,
              lines: [],
              words: [],
              shots: [],
            },
          },
          { signal: controller.signal },
        ),
      ).rejects.toBeInstanceOf(RenderCancelledError);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
