import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { readJsonIfExists, updateJobState, writeJsonAtomic } from "@meocam/pipeline";
import { resolveSharedSceneAsset } from "@meocam/shared-scene";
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

function sha256Buffer(buf: Buffer | string): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function computeProjectRenderHash(project: RenderProjectInput): string {
  return sha256Buffer(
    JSON.stringify({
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

function isChunkCompleteOnDisk(framesDir: string, range: ChunkRange): boolean {
  for (let f = range.startFrame; f < range.endFrame; f += 1) {
    const filePath = path.join(framesDir, frameFileName(f));
    if (!fs.existsSync(filePath)) {
      return false;
    }
    const stat = fs.statSync(filePath);
    if (stat.size < 128) {
      return false;
    }
  }
  return true;
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new RenderCancelledError();
  }
}

interface InitializedPageSession {
  browser: Browser;
  page: Page;
  usesHardwareGpu: boolean;
  glVendor: string;
  glRenderer: string;
}

export const PLAYWRIGHT_LAUNCH_ARGS: readonly string[] = [
  "--use-gl=angle",
  "--enable-webgl",
  "--ignore-gpu-blocklist",
];

async function openInitializedSkillPage(
  project: RenderProjectInput,
): Promise<InitializedPageSession> {
  const browser = await chromium.launch({
    headless: true,
    args: [...PLAYWRIGHT_LAUNCH_ARGS],
  });

  try {
    const context = await browser.newContext({
      viewport: { width: project.width, height: project.height },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    // Section 12: Strictly whitelist local assets under http://meocam.local/ and block ALL external requests
    await page.route("**/*", async (route) => {
      const url = route.request().url();
      const resolved = resolveSharedSceneAsset(url, project.workspaceRoot);
      if (resolved.allowed && resolved.filePath && resolved.contentType) {
        const body = fs.readFileSync(resolved.filePath);
        await route.fulfill({
          status: 200,
          contentType: resolved.contentType,
          body,
        });
        return;
      }
      await route.abort("blockedbyclient");
    });

    const pageErrors: string[] = [];
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    const entryUrl = `http://meocam.local/skill/${project.skillId}/index.html`;
    await page.goto(entryUrl, { waitUntil: "load" });
    await page.waitForFunction(
      () => (window as unknown as { __CARTOON_3D_READY?: boolean }).__CARTOON_3D_READY === true,
      { timeout: 30_000 },
    );

    const initResult = await page.evaluate(
      async (payload) => {
        const w = window as unknown as {
          init: (data: unknown) => Promise<{
            ok: boolean;
            usesHardwareGpu: boolean;
            glVendor: string;
            glRenderer: string;
          }>;
        };
        return w.init(payload);
      },
      {
        width: project.width,
        height: project.height,
        fps: project.fps,
        wordsJson: project.wordsJson,
        palette: project.palette ?? null,
      },
    );

    if (pageErrors.length > 0) {
      throw new Error(`Skill page runtime error during init: ${pageErrors.join("; ")}`);
    }

    return {
      browser,
      page,
      usesHardwareGpu: initResult.usesHardwareGpu,
      glVendor: initResult.glVendor,
      glRenderer: initResult.glRenderer,
    };
  } catch (err) {
    await browser.close().catch(() => undefined);
    throw err;
  }
}

/**
 * Playwright Render Engine (PLAN.md Section 10.4):
 * - Deterministic frame-by-frame PNG capture via window.init(data) & window.renderFrame(f)
 * - 300-frame chunking with browser restart between chunks & resumable render/chunks.json
 * - WebGL context-loss auto-restart per chunk
 * - AbortSignal cancellation
 * - Offline network blocking via page.route
 * - Double-render determinism SHA-256 verification + Section 7 QA + FFmpeg/ffprobe QA
 */
export class PlaywrightRenderEngine implements RenderEngine {
  readonly name = "playwright";

  async stills(
    project: RenderProjectInput,
    frames: StillFrameRequest[],
    opts: RenderStillsOptions = {},
  ): Promise<RenderStillsResult> {
    const log = opts.onLog ?? (() => undefined);
    const stillsDir = opts.outDir ?? path.join(project.projectDir, "stills");
    fs.mkdirSync(stillsDir, { recursive: true });

    assertNotAborted(opts.signal);
    const session = await openInitializedSkillPage(project);
    const results: RenderStillEntry[] = [];

    try {
      const stageLocator = session.page.locator("#stage");
      for (const req of frames) {
        assertNotAborted(opts.signal);
        const qa = await session.page.evaluate(async (f) => {
          const w = window as unknown as {
            renderFrame: (frameIndex: number) => Promise<FrameSection7Report>;
          };
          return w.renderFrame(f);
        }, req.frame);

        const pngBuf = await stageLocator.screenshot({ type: "png" });
        const outPath = path.join(stillsDir, req.fileName);
        fs.writeFileSync(outPath, pngBuf);

        results.push({
          frame: req.frame,
          shotId: req.shotId,
          filePath: outPath,
          sha256: sha256Buffer(pngBuf),
          qa,
        });
        log(`[stills] rendered frame ${req.frame} -> ${req.fileName} (ok=${qa.ok})`);
      }

      return {
        ok: results.every((r) => r.qa.ok),
        stillsDir,
        usesHardwareGpu: session.usesHardwareGpu,
        glVendor: session.glVendor,
        glRenderer: session.glRenderer,
        stills: results,
      };
    } finally {
      await session.browser.close().catch(() => undefined);
    }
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

    let deterministicCheck = {
      frame: deterministicTargetFrame,
      hashA: "",
      hashB: "",
      match: false,
    };

    let usesHardwareGpu = false;
    let glVendor = "unknown";
    let glRenderer = "unknown";
    let chunksRendered = 0;
    let chunksReused = 0;
    let completedFrames = 0;

    // Pre-count valid reusable chunks
    for (const range of ranges) {
      if (completedChunkSet.has(range.index) && isChunkCompleteOnDisk(framesDir, range)) {
        completedFrames += range.endFrame - range.startFrame;
        chunksReused += 1;
      } else {
        completedChunkSet.delete(range.index);
      }
    }

    const section7Summary: Section7SummaryReport = {
      ok: true,
      inspectedFrames: 0,
      failedFrames: 0,
      wallPenetrations: 0,
      captionFaceOverlaps: 0,
      actorGeometryFailures: 0,
      protrudingEyeMeshesDetected: 0,
      anchorFailures: 0,
      sampleFailures: [],
    };

    const recordFrameQa = (qa: FrameSection7Report) => {
      section7Summary.inspectedFrames += 1;
      const reasons: string[] = [];
      if (qa.camera.wallPenetration) {
        section7Summary.wallPenetrations += 1;
        reasons.push("camera wall penetration");
      }
      if (qa.caption.overlapsFace) {
        section7Summary.captionFaceOverlaps += 1;
        reasons.push("caption overlaps face");
      }
      for (const actor of qa.actors) {
        if (actor.hasProtrudingEyeMeshes) {
          section7Summary.protrudingEyeMeshesDetected += 1;
          reasons.push(`${actor.id} protruding eye mesh`);
        }
        if (!actor.ok) {
          section7Summary.actorGeometryFailures += 1;
          reasons.push(`${actor.id} geometry/framing fail`);
        }
      }
      for (const ac of qa.anchorChecks) {
        if (!ac.ok) {
          section7Summary.anchorFailures += 1;
          reasons.push(`${ac.actorId} anchor ${ac.anchor} delta=${ac.deltaY}`);
        }
      }
      if (!qa.ok || reasons.length > 0) {
        section7Summary.failedFrames += 1;
        section7Summary.ok = false;
        if (section7Summary.sampleFailures.length < 10) {
          section7Summary.sampleFailures.push({
            frame: qa.frame,
            shotId: qa.shotId,
            reason: reasons.join(", ") || "unknown Section 7 failure",
          });
        }
      }
    };

    const captureStartedAt = Date.now();
    let capturedThisRun = 0;

    try {
      for (const range of ranges) {
        assertNotAborted(opts.signal);

        if (completedChunkSet.has(range.index)) {
          log(
            `[render] chunk ${range.index + 1}/${ranges.length} (${range.startFrame}..${range.endFrame - 1}): reused from disk`,
          );
          continue;
        }

        // Render chunk with up to 1 automatic browser restart on WebGL context loss (Section 10.4)
        let chunkSucceeded = false;
        for (let attempt = 1; attempt <= 2 && !chunkSucceeded; attempt += 1) {
          assertNotAborted(opts.signal);
          log(
            `[render] chunk ${range.index + 1}/${ranges.length} (${range.startFrame}..${range.endFrame - 1}), attempt ${attempt}...`,
          );

          const session = await openInitializedSkillPage(project);
          usesHardwareGpu = session.usesHardwareGpu;
          glVendor = session.glVendor;
          glRenderer = session.glRenderer;

          try {
            const stageLocator = session.page.locator("#stage");

            for (let f = range.startFrame; f < range.endFrame; f += 1) {
              if (f % 10 === 0) {
                assertNotAborted(opts.signal);
              }

              const qa = await session.page.evaluate(async (idx) => {
                const w = window as unknown as {
                  renderFrame: (frameIndex: number) => Promise<FrameSection7Report>;
                };
                return w.renderFrame(idx);
              }, f);

              const pngBuf = await stageLocator.screenshot({ type: "png" });
              fs.writeFileSync(path.join(framesDir, frameFileName(f)), pngBuf);
              recordFrameQa(qa);

              // Deterministic double-render check on the designated sample frame
              if (f === deterministicTargetFrame && !deterministicCheck.match) {
                const hashA = sha256Buffer(pngBuf);
                await session.page.evaluate(async (idx) => {
                  const w = window as unknown as {
                    renderFrame: (frameIndex: number) => Promise<FrameSection7Report>;
                  };
                  return w.renderFrame(idx);
                }, f);
                const pngBufB = await stageLocator.screenshot({ type: "png" });
                const hashB = sha256Buffer(pngBufB);
                deterministicCheck = {
                  frame: f,
                  hashA,
                  hashB,
                  match: hashA === hashB,
                };
              }

              completedFrames += 1;
              capturedThisRun += 1;
              if (opts.onProgress && (f % 15 === 0 || f === range.endFrame - 1)) {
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
            }

            chunkSucceeded = true;
          } catch (err) {
            if (err instanceof RenderCancelledError) {
              throw err;
            }
            const msg = err instanceof Error ? err.message : String(err);
            if (attempt === 1 && /WEBGL_CONTEXT_LOST/i.test(msg)) {
              log(`[render] WebGL context lost in chunk ${range.index + 1}; restarting browser once...`);
              continue;
            }
            throw err;
          } finally {
            await session.browser.close().catch(() => undefined);
          }
        }

        completedChunkSet.add(range.index);
        chunksRendered += 1;
        manifest.completedChunks = Array.from(completedChunkSet).sort((a, b) => a - b);
        manifest.updatedAt = new Date().toISOString();
        writeJsonAtomic(manifestPath, manifest);
        opts.onChunkComplete?.(range.index, ranges.length);
      }

      // If all chunks were reused from disk, still run a fast deterministic double-render check
      if (!deterministicCheck.hashA) {
        const session = await openInitializedSkillPage(project);
        usesHardwareGpu = session.usesHardwareGpu;
        glVendor = session.glVendor;
        glRenderer = session.glRenderer;
        try {
          const stageLocator = session.page.locator("#stage");
          await session.page.evaluate(async (idx) => {
            const w = window as unknown as {
              renderFrame: (frameIndex: number) => Promise<FrameSection7Report>;
            };
            return w.renderFrame(idx);
          }, deterministicTargetFrame);
          const bufA = await stageLocator.screenshot({ type: "png" });

          const qa = await session.page.evaluate(async (idx) => {
            const w = window as unknown as {
              renderFrame: (frameIndex: number) => Promise<FrameSection7Report>;
            };
            return w.renderFrame(idx);
          }, deterministicTargetFrame);
          const bufB = await stageLocator.screenshot({ type: "png" });
          recordFrameQa(qa);

          const hashA = sha256Buffer(bufA);
          const hashB = sha256Buffer(bufB);
          deterministicCheck = {
            frame: deterministicTargetFrame,
            hashA,
            hashB,
            match: hashA === hashB,
          };
        } finally {
          await session.browser.close().catch(() => undefined);
        }
      }

      const captureElapsedSec = Number(((Date.now() - captureStartedAt) / 1000).toFixed(2));
      const captureFps =
        capturedThisRun > 0 && captureElapsedSec > 0
          ? Number((capturedThisRun / captureElapsedSec).toFixed(2))
          : 0;

      // --- Encode MP4 via FFmpeg (argument array only, atomic rename) ---
      assertNotAborted(opts.signal);
      opts.onProgress?.({
        phase: "encode",
        completedFrames: totalFrames,
        totalFrames,
        chunkIndex: ranges.length - 1,
        totalChunks: ranges.length,
      });

      const encodeStartedAt = Date.now();
      log(`[encode] muxing ${totalFrames} PNG frames + mix.wav -> ${outMp4Path}...`);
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

      const totalElapsedSec = Number(((Date.now() - totalStartedAt) / 1000).toFixed(2));
      const overallOk = deterministicCheck.match && videoQa.ok && section7Summary.ok;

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
        usesHardwareGpu,
        glVendor,
        glRenderer,
        captureElapsedSec,
        encodeElapsedSec,
        totalElapsedSec,
        captureFps,
        deterministicCheck,
        videoQa,
        section7Qa: section7Summary,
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
                ...section7Summary.sampleFailures.map(
                  (f) => `Frame ${f.frame} (${f.shotId}): ${f.reason}`,
                ),
              ]
                .filter(Boolean)
                .join("; "),
              hint: "Inspect render/qa-report.json and stills to diagnose the failing frame.",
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
        hint: "Check Playwright Chromium installation and run 'pnpm studio:doctor'.",
      });
      throw err;
    }
  }
}
