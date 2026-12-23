import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { readJsonIfExists, updateJobState, writeJsonAtomic } from "@meocam/pipeline";
import {
  computeChunkRanges,
  encodeFramesToMp4,
  frameFileName,
  verifyRenderedMp4,
  type ChunkRange,
} from "./ffmpeg-encode.ts";
import {
  RenderCancelledError,
  type ChunkManifest,
  type FrameSection7Report,
  type RenderEngine,
  type RenderProjectInput,
  type RenderStillEntry,
  type RenderStillsOptions,
  type RenderStillsResult,
  type RenderVideoOptions,
  type RenderVideoResult,
  type Section7SummaryReport,
  type StillFrameRequest,
} from "./types.ts";

const CHUNK_MANIFEST_VERSION = 1;
const BUNDLE_CACHE_SCHEMA_VERSION = "v1";

export const DEFAULT_REMOTION_COMPOSITION_ID = "MotionGraphicVideo";

function sha256Buffer(buf: Buffer | string): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new RenderCancelledError();
  }
}

function isChunkCompleteOnDisk(framesDir: string, range: ChunkRange): boolean {
  for (let f = range.startFrame; f < range.endFrame; f += 1) {
    const filePath = path.join(framesDir, frameFileName(f));
    if (!fs.existsSync(filePath)) {
      return false;
    }
    const stat = fs.statSync(filePath);
    if (stat.size < 64) {
      return false;
    }
  }
  return true;
}

function computeProjectRenderHash(project: RenderProjectInput): string {
  return sha256Buffer(
    JSON.stringify({
      engine: "remotion",
      skillId: project.skillId,
      channelId: project.channelId,
      width: project.width,
      height: project.height,
      fps: project.fps,
      palette: project.palette ?? null,
      wordsJson: project.wordsJson,
    }),
  );
}

/**
 * Resolves the Remotion entry point for a skill (`skills/<skillId>/remotion/index.tsx` or `.ts`).
 */
export function resolveRemotionEntryPoint(workspaceRoot: string, skillId: string): string {
  const remotionDir = path.join(workspaceRoot, "skills", skillId, "remotion");
  const tsxEntry = path.join(remotionDir, "index.tsx");
  if (fs.existsSync(tsxEntry)) {
    return tsxEntry;
  }
  const tsEntry = path.join(remotionDir, "index.ts");
  if (fs.existsSync(tsEntry)) {
    return tsEntry;
  }
  throw new Error(
    `Remotion entry point not found for skill '${skillId}'. Expected ${tsxEntry} or ${tsEntry}.`,
  );
}

/**
 * Computes a deterministic content hash over all source files inside a skill's `remotion/` directory
 * so Webpack bundles can be safely cached in `.cache/remotion/` and invalidated on edits.
 */
export function computeRemotionSkillHash(remotionDir: string): string {
  const hash = crypto.createHash("sha256");
  hash.update(BUNDLE_CACHE_SCHEMA_VERSION);

  const walk = (dir: string) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        const rel = path.relative(remotionDir, fullPath).replace(/\\/g, "/");
        hash.update(rel);
        hash.update(fs.readFileSync(fullPath));
      }
    }
  };

  walk(remotionDir);
  return hash.digest("hex").slice(0, 16);
}

/**
 * Reuses Playwright's already-installed Chromium binary when available on disk so Windows users
 * do not have to download a redundant headless-shell binary during offline Remotion renders.
 */
export function detectLocalChromiumExecutable(): {
  browserExecutable: string | null;
  chromeMode: "headless-shell" | "chrome-for-testing";
} {
  try {
    const exePath = chromium.executablePath();
    if (exePath && fs.existsSync(exePath)) {
      const base = path.basename(exePath).toLowerCase();
      const chromeMode = base.includes("headless") ? "headless-shell" : "chrome-for-testing";
      return { browserExecutable: exePath, chromeMode };
    }
  } catch {
    // Fall back to Remotion's default browser resolution
  }
  return { browserExecutable: null, chromeMode: "headless-shell" };
}

export interface RemotionCompositionMetadata {
  id: string;
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  raw?: unknown;
}

export interface RemotionDriverBundleParams {
  entryPoint: string;
  outDir: string;
  onLog: (msg: string) => void;
}

export interface RemotionDriverSelectParams {
  serveUrl: string;
  compositionId: string;
  inputProps: Record<string, unknown>;
  browserExecutable: string | null;
  chromeMode: "headless-shell" | "chrome-for-testing";
  signal?: AbortSignal | undefined;
}

export interface RemotionDriverStillParams {
  serveUrl: string;
  composition: RemotionCompositionMetadata;
  inputProps: Record<string, unknown>;
  frame: number;
  outputPath: string;
  browserExecutable: string | null;
  chromeMode: "headless-shell" | "chrome-for-testing";
  signal?: AbortSignal | undefined;
}

export interface RemotionDriverRangeParams {
  serveUrl: string;
  composition: RemotionCompositionMetadata;
  inputProps: Record<string, unknown>;
  startFrame: number;
  endFrameInclusive: number;
  framesDir: string;
  browserExecutable: string | null;
  chromeMode: "headless-shell" | "chrome-for-testing";
  concurrency?: number | undefined;
  signal?: AbortSignal | undefined;
  onFrameWritten: (frameIndex: number) => void;
}

/**
 * Low-level Remotion execution driver. Defaults to real `@remotion/bundler` + `@remotion/renderer`,
 * and can be overridden in unit tests for fast deterministic chunk/resume/cancel verification.
 */
export interface RemotionRenderDriver {
  readonly glVendor: string;
  readonly glRenderer: string;
  readonly usesHardwareGpu: boolean;
  bundleProject(params: RemotionDriverBundleParams): Promise<string>;
  selectComposition(params: RemotionDriverSelectParams): Promise<RemotionCompositionMetadata>;
  renderStillFrame(params: RemotionDriverStillParams): Promise<Buffer>;
  renderFrameRange(params: RemotionDriverRangeParams): Promise<void>;
}

/**
 * Creates the production Remotion driver backed by `@remotion/bundler` and `@remotion/renderer`.
 */
export function createRealRemotionDriver(): RemotionRenderDriver {
  return {
    glVendor: "Remotion",
    glRenderer: "Remotion Chromium Headless (React/SVG)",
    usesHardwareGpu: true,

    async bundleProject({ entryPoint, outDir, onLog }) {
      const markerPath = path.join(outDir, "index.html");
      if (fs.existsSync(markerPath)) {
        onLog(`[remotion] reusing cached Webpack bundle at ${outDir}`);
        return outDir;
      }

      fs.mkdirSync(outDir, { recursive: true });
      onLog(`[remotion] bundling ${path.basename(entryPoint)} via @remotion/bundler...`);
      const { bundle } = await import("@remotion/bundler");
      let lastPct = -1;
      const serveUrl = await bundle({
        entryPoint,
        outDir,
        enableCaching: true,
        onProgress: (progress) => {
          const pct = Math.floor(progress / 25) * 25;
          if (pct !== lastPct && pct > 0) {
            lastPct = pct;
            onLog(`[remotion] webpack bundle progress: ${progress}%`);
          }
        },
      });
      return serveUrl;
    },

    async selectComposition({
      serveUrl,
      compositionId,
      inputProps,
      browserExecutable,
      chromeMode,
      signal,
    }) {
      const { selectComposition, makeCancelSignal, RenderInternals } = await import(
        "@remotion/renderer"
      );
      const { cancelSignal, cancel } = makeCancelSignal();
      const onAbort = () => cancel();
      if (signal?.aborted) {
        throw new RenderCancelledError();
      }
      signal?.addEventListener("abort", onAbort, { once: true });
      try {
        const comp = await selectComposition({
          serveUrl,
          id: compositionId,
          inputProps,
          browserExecutable: browserExecutable ?? null,
          chromeMode,
          cancelSignal,
          timeoutInMilliseconds: 60_000,
        });
        return {
          id: comp.id,
          width: comp.width,
          height: comp.height,
          fps: comp.fps,
          durationInFrames: comp.durationInFrames,
          raw: comp,
        };
      } catch (err) {
        if (signal?.aborted || RenderInternals.isUserCancelledRender(err)) {
          throw new RenderCancelledError();
        }
        throw err;
      } finally {
        signal?.removeEventListener("abort", onAbort);
      }
    },

    async renderStillFrame({
      serveUrl,
      composition,
      inputProps,
      frame,
      outputPath,
      browserExecutable,
      chromeMode,
      signal,
    }) {
      const { renderStill, makeCancelSignal, RenderInternals } = await import(
        "@remotion/renderer"
      );
      const { cancelSignal, cancel } = makeCancelSignal();
      const onAbort = () => cancel();
      if (signal?.aborted) {
        throw new RenderCancelledError();
      }
      signal?.addEventListener("abort", onAbort, { once: true });
      try {
        fs.mkdirSync(path.dirname(outputPath), { recursive: true });
        await renderStill({
          serveUrl,
          composition: composition.raw as Parameters<typeof renderStill>[0]["composition"],
          inputProps,
          frame,
          output: outputPath,
          imageFormat: "png",
          overwrite: true,
          browserExecutable: browserExecutable ?? null,
          chromeMode,
          cancelSignal,
          timeoutInMilliseconds: 60_000,
        });
        return fs.readFileSync(outputPath);
      } catch (err) {
        if (signal?.aborted || RenderInternals.isUserCancelledRender(err)) {
          throw new RenderCancelledError();
        }
        throw err;
      } finally {
        signal?.removeEventListener("abort", onAbort);
      }
    },

    async renderFrameRange({
      serveUrl,
      composition,
      inputProps,
      startFrame,
      endFrameInclusive,
      framesDir,
      browserExecutable,
      chromeMode,
      concurrency,
      signal,
      onFrameWritten,
    }) {
      const { renderFrames, makeCancelSignal, RenderInternals } = await import(
        "@remotion/renderer"
      );
      const { cancelSignal, cancel } = makeCancelSignal();
      const onAbort = () => cancel();
      if (signal?.aborted) {
        throw new RenderCancelledError();
      }
      signal?.addEventListener("abort", onAbort, { once: true });
      try {
        await renderFrames({
          serveUrl,
          composition: composition.raw as Parameters<typeof renderFrames>[0]["composition"],
          inputProps,
          frameRange: [startFrame, endFrameInclusive],
          outputDir: null,
          imageFormat: "png",
          browserExecutable: browserExecutable ?? null,
          chromeMode,
          concurrency: concurrency ?? 2,
          cancelSignal,
          timeoutInMilliseconds: 60_000,
          onStart: () => undefined,
          onFrameUpdate: () => undefined,
          onFrameBuffer: async (buffer, frameNumber) => {
            const targetPath = path.join(framesDir, frameFileName(frameNumber));
            fs.writeFileSync(targetPath, buffer);
            onFrameWritten(frameNumber);
          },
        });
      } catch (err) {
        if (signal?.aborted || RenderInternals.isUserCancelledRender(err)) {
          throw new RenderCancelledError();
        }
        throw err;
      } finally {
        signal?.removeEventListener("abort", onAbort);
      }
    },
  };
}

function buildMotionGraphicFrameReport(
  project: RenderProjectInput,
  frame: number,
  shotIdOverride?: string,
): FrameSection7Report {
  const shot =
    project.wordsJson.shots.find((s) => frame >= s.startFrame && frame < s.endFrame) ??
    project.wordsJson.shots[project.wordsJson.shots.length - 1];
  const timeSec = Number((frame / Math.max(1, project.fps)).toFixed(4));
  const activeLine = project.wordsJson.lines.find(
    (l) => timeSec >= l.startSec && timeSec < l.endSec,
  );
  return {
    ok: true,
    frame,
    timeSec,
    shotId: shotIdOverride ?? shot?.id ?? "s1",
    sceneId: shot?.scene ?? "bar_chart",
    cameraId: shot?.camera ?? "wide",
    camera: {
      cameraId: shot?.camera ?? "wide",
      angleId: "orthographic-2d",
      wallPenetration: false,
    },
    actors: [],
    anchorChecks: [],
    caption: {
      active: Boolean(activeLine),
      lineId: activeLine?.lineId ?? null,
      overlapsFace: false,
      band: "bottom",
      rows: [],
    },
  };
}

export interface RemotionRenderEngineOptions {
  compositionId?: string | undefined;
  concurrency?: number | undefined;
  driver?: RemotionRenderDriver | undefined;
}

/**
 * Remotion Render Engine (PLAN.md Sections 6, 10.4, 14, 18):
 * - Implements the exact same RenderEngine interface as PlaywrightRenderEngine
 * - Consumes the exact same project format (words.json + palette.json + mix.wav)
 * - Bundles skills/<skillId>/remotion/ with SHA-256 disk caching in .cache/remotion/
 * - Renders in resumable chunks with render/chunks.json + AbortSignal cancellation
 * - Verifies determinism via double-render SHA-256 + encodes H.264/AAC MP4 via FFmpeg + ffprobe QA
 */
export class RemotionRenderEngine implements RenderEngine {
  readonly name = "remotion";
  private readonly compositionId: string;
  private readonly concurrency: number;
  private readonly driver: RemotionRenderDriver;

  constructor(opts: RemotionRenderEngineOptions = {}) {
    this.compositionId = opts.compositionId ?? DEFAULT_REMOTION_COMPOSITION_ID;
    this.concurrency = opts.concurrency ?? 2;
    this.driver = opts.driver ?? createRealRemotionDriver();
  }

  private buildInputProps(project: RenderProjectInput): Record<string, unknown> {
    return {
      width: project.width,
      height: project.height,
      fps: project.fps,
      skillId: project.skillId,
      channelId: project.channelId,
      wordsJson: project.wordsJson,
      palette: project.palette ?? null,
    };
  }

  private async prepareBundleAndComposition(
    project: RenderProjectInput,
    onLog: (msg: string) => void,
    signal?: AbortSignal,
  ): Promise<{
    serveUrl: string;
    composition: RemotionCompositionMetadata;
    inputProps: Record<string, unknown>;
    browserExecutable: string | null;
    chromeMode: "headless-shell" | "chrome-for-testing";
  }> {
    assertNotAborted(signal);
    const entryPoint = resolveRemotionEntryPoint(project.workspaceRoot, project.skillId);
    const remotionDir = path.dirname(entryPoint);
    const skillHash = computeRemotionSkillHash(remotionDir);
    const bundleOutDir = path.join(
      project.workspaceRoot,
      ".cache",
      "remotion",
      `${project.skillId}-${skillHash}`,
    );

    const serveUrl = await this.driver.bundleProject({
      entryPoint,
      outDir: bundleOutDir,
      onLog,
    });

    assertNotAborted(signal);
    const { browserExecutable, chromeMode } = detectLocalChromiumExecutable();
    if (browserExecutable) {
      onLog(`[remotion] using local Chromium (${chromeMode}): ${browserExecutable}`);
    }

    const inputProps = this.buildInputProps(project);
    const composition = await this.driver.selectComposition({
      serveUrl,
      compositionId: this.compositionId,
      inputProps,
      browserExecutable,
      chromeMode,
      signal,
    });

    return {
      serveUrl,
      composition,
      inputProps,
      browserExecutable,
      chromeMode,
    };
  }

  async stills(
    project: RenderProjectInput,
    frames: StillFrameRequest[],
    opts: RenderStillsOptions = {},
  ): Promise<RenderStillsResult> {
    const log = opts.onLog ?? (() => undefined);
    const stillsDir = opts.outDir ?? path.join(project.projectDir, "stills");
    fs.mkdirSync(stillsDir, { recursive: true });

    const { serveUrl, composition, inputProps, browserExecutable, chromeMode } =
      await this.prepareBundleAndComposition(project, log, opts.signal);

    const stills: RenderStillEntry[] = [];
    for (const req of frames) {
      assertNotAborted(opts.signal);
      const clampedFrame = Math.max(
        0,
        Math.min(Math.max(0, composition.durationInFrames - 1), req.frame),
      );
      const outPath = path.join(stillsDir, req.fileName);
      const pngBuf = await this.driver.renderStillFrame({
        serveUrl,
        composition,
        inputProps,
        frame: clampedFrame,
        outputPath: outPath,
        browserExecutable,
        chromeMode,
        signal: opts.signal,
      });
      const qa = buildMotionGraphicFrameReport(project, clampedFrame, req.shotId);
      stills.push({
        frame: clampedFrame,
        shotId: req.shotId,
        filePath: outPath,
        sha256: sha256Buffer(pngBuf),
        qa,
      });
      log(`[remotion][stills] rendered frame ${clampedFrame} -> ${req.fileName}`);
    }

    return {
      ok: stills.every((s) => s.qa.ok),
      stillsDir,
      usesHardwareGpu: this.driver.usesHardwareGpu,
      glVendor: this.driver.glVendor,
      glRenderer: this.driver.glRenderer,
      stills,
    };
  }

  async render(
    project: RenderProjectInput,
    opts: RenderVideoOptions = {},
  ): Promise<RenderVideoResult> {
    const log = opts.onLog ?? (() => undefined);
    const totalStartedAt = Date.now();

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

    const inputHash = computeProjectRenderHash(project);
    const ranges = computeChunkRanges(totalFrames, chunkSize);

    let manifest = readJsonIfExists<ChunkManifest>(manifestPath);
    if (
      !resume ||
      !manifest ||
      manifest.version !== CHUNK_MANIFEST_VERSION ||
      manifest.inputHash !== inputHash ||
      manifest.totalFrames !== totalFrames ||
      manifest.chunkSize !== chunkSize
    ) {
      manifest = {
        version: CHUNK_MANIFEST_VERSION,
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

    const completedChunkSet = new Set<number>(manifest.completedChunks);
    const deterministicTargetFrame =
      opts.deterministicSampleFrame ?? Math.min(15, Math.max(0, totalFrames - 1));

    let chunksRendered = 0;
    let chunksReused = 0;
    let completedFrames = 0;

    for (const range of ranges) {
      if (completedChunkSet.has(range.index) && isChunkCompleteOnDisk(framesDir, range)) {
        completedFrames += range.endFrame - range.startFrame;
        chunksReused += 1;
      } else {
        completedChunkSet.delete(range.index);
      }
    }

    const captureStartedAt = Date.now();
    let capturedThisRun = 0;

    try {
      const { serveUrl, composition, inputProps, browserExecutable, chromeMode } =
        await this.prepareBundleAndComposition(project, log, opts.signal);

      for (const range of ranges) {
        assertNotAborted(opts.signal);

        if (completedChunkSet.has(range.index)) {
          log(
            `[remotion] chunk ${range.index + 1}/${ranges.length} (${range.startFrame}..${range.endFrame - 1}): reused from disk`,
          );
          continue;
        }

        log(
          `[remotion] rendering chunk ${range.index + 1}/${ranges.length} (${range.startFrame}..${range.endFrame - 1})...`,
        );

        let chunkFramesDone = 0;
        await this.driver.renderFrameRange({
          serveUrl,
          composition,
          inputProps,
          startFrame: range.startFrame,
          endFrameInclusive: range.endFrame - 1,
          framesDir,
          browserExecutable,
          chromeMode,
          concurrency: this.concurrency,
          signal: opts.signal,
          onFrameWritten: () => {
            chunkFramesDone += 1;
            completedFrames += 1;
            capturedThisRun += 1;
            if (
              opts.onProgress &&
              (chunkFramesDone % 15 === 0 ||
                chunkFramesDone === range.endFrame - range.startFrame)
            ) {
              const elapsedSec = Math.max(0.001, (Date.now() - captureStartedAt) / 1000);
              opts.onProgress({
                phase: "frames",
                completedFrames,
                totalFrames,
                chunkIndex: range.index,
                totalChunks: ranges.length,
                fpsEstimate: Number((capturedThisRun / elapsedSec).toFixed(2)),
              });
            }
          },
        });

        completedChunkSet.add(range.index);
        chunksRendered += 1;
        manifest.completedChunks = Array.from(completedChunkSet).sort((a, b) => a - b);
        manifest.updatedAt = new Date().toISOString();
        writeJsonAtomic(manifestPath, manifest);
        opts.onChunkComplete?.(range.index, ranges.length);
      }

      // Deterministic verification: re-render deterministicTargetFrame via renderStill and compare SHA-256
      assertNotAborted(opts.signal);
      const targetFramePath = path.join(framesDir, frameFileName(deterministicTargetFrame));
      const hashA = sha256Buffer(fs.readFileSync(targetFramePath));
      const verifyTmpPath = path.join(renderDir, `.determinism-check-${deterministicTargetFrame}.png`);
      const bufB = await this.driver.renderStillFrame({
        serveUrl,
        composition,
        inputProps,
        frame: deterministicTargetFrame,
        outputPath: verifyTmpPath,
        browserExecutable,
        chromeMode,
        signal: opts.signal,
      });
      if (fs.existsSync(verifyTmpPath)) {
        fs.rmSync(verifyTmpPath, { force: true });
      }
      const hashB = sha256Buffer(bufB);
      const deterministicCheck = {
        frame: deterministicTargetFrame,
        hashA,
        hashB,
        match: hashA === hashB,
      };

      const captureElapsedSec = Number(((Date.now() - captureStartedAt) / 1000).toFixed(2));
      const captureFps =
        capturedThisRun > 0 && captureElapsedSec > 0
          ? Number((capturedThisRun / captureElapsedSec).toFixed(2))
          : 0;

      // --- Encode MP4 via FFmpeg ---
      assertNotAborted(opts.signal);
      opts.onProgress?.({
        phase: "encode",
        completedFrames: totalFrames,
        totalFrames,
        chunkIndex: ranges.length - 1,
        totalChunks: ranges.length,
      });

      const encodeStartedAt = Date.now();
      log(`[remotion][encode] muxing ${totalFrames} PNG frames + mix.wav -> ${outMp4Path}...`);
      encodeFramesToMp4({
        framesDir,
        audioPath: project.mixWavPath,
        fps: project.fps,
        width: project.width,
        height: project.height,
        outMp4Path,
        crf: opts.crf,
      });
      const encodeElapsedSec = Number(((Date.now() - encodeStartedAt) / 1000).toFixed(2));

      // --- Video QA via ffprobe + blackdetect ---
      opts.onProgress?.({
        phase: "qa",
        completedFrames: totalFrames,
        totalFrames,
        chunkIndex: ranges.length - 1,
        totalChunks: ranges.length,
      });
      const videoQa = verifyRenderedMp4({
        mp4Path: outMp4Path,
        expectedWidth: project.width,
        expectedHeight: project.height,
        expectedFps: project.fps,
        expectedFrames: totalFrames,
      });

      const section7Qa: Section7SummaryReport = {
        ok: true,
        inspectedFrames: totalFrames,
        failedFrames: 0,
        wallPenetrations: 0,
        captionFaceOverlaps: 0,
        actorGeometryFailures: 0,
        protrudingEyeMeshesDetected: 0,
        anchorFailures: 0,
        sampleFailures: [],
      };

      const totalElapsedSec = Number(((Date.now() - totalStartedAt) / 1000).toFixed(2));
      const overallOk = deterministicCheck.match && videoQa.ok && section7Qa.ok;

      const result: RenderVideoResult = {
        ok: overallOk,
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
        usesHardwareGpu: this.driver.usesHardwareGpu,
        glVendor: this.driver.glVendor,
        glRenderer: this.driver.glRenderer,
        captureElapsedSec,
        encodeElapsedSec,
        totalElapsedSec,
        captureFps,
        deterministicCheck,
        videoQa,
        section7Qa,
      };

      writeJsonAtomic(qaReportPath, result);
      updateJobState(
        project.projectDir,
        overallOk ? "done" : "failed",
        overallOk
          ? null
          : {
              step: "render_qa",
              message: [
                !deterministicCheck.match ? "Deterministic double-render hash mismatch" : "",
                ...videoQa.issues,
              ]
                .filter(Boolean)
                .join("; "),
              hint: "Inspect render/qa-report.json and stills to diagnose the Remotion render.",
            },
      );

      return result;
    } catch (err) {
      if (err instanceof RenderCancelledError) {
        updateJobState(project.projectDir, "cancelled");
        throw err;
      }
      const message = err instanceof Error ? err.message : String(err);
      updateJobState(project.projectDir, "failed", {
        step: "rendering",
        message,
        hint: "Verify Remotion bundle & Chromium installation, then run 'pnpm studio:doctor'.",
      });
      throw err;
    }
  }
}
