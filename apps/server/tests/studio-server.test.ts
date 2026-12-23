import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import {
  createSyntheticAudioProviders,
  type RenderEngine,
  type RenderProjectInput,
  type RenderStillsOptions,
  type RenderStillsResult,
  type RenderVideoOptions,
  type RenderVideoResult,
  type StillFrameRequest,
} from "@meocam/render";
import { PROJECT_LOCK_FILE, updateJobState, writeJsonAtomic } from "@meocam/pipeline";
import { createStudioServer } from "../src/app.ts";
import { startStudioServer } from "../src/index.ts";

const WORKSPACE_ROOT = path.resolve(import.meta.dirname, "..", "..", "..");

function createMinimalPngBuffer(width = 8, height = 8, rgb: [number, number, number] = [242, 107, 29]): Buffer {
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
    const crcInput = Buffer.concat([typeBuf, data]);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(crcInput), 0);
    return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rowLen = 1 + width * 3;
  const raw = Buffer.alloc(rowLen * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * rowLen;
    raw[rowStart] = 0;
    for (let x = 0; x < width; x += 1) {
      raw[rowStart + 1 + x * 3] = rgb[0];
      raw[rowStart + 1 + x * 3 + 1] = rgb[1];
      raw[rowStart + 1 + x * 3 + 2] = rgb[2];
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

function createFakeRenderEngine(): RenderEngine {
  const pngBytes = createMinimalPngBuffer(16, 16);
  const sha = crypto.createHash("sha256").update(pngBytes).digest("hex");
  const mp4Stub = Buffer.concat([
    Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]),
    Buffer.alloc(2048, 0x41),
  ]);

  return {
    name: "mock-test-engine",
    async stills(
      project: RenderProjectInput,
      frames: StillFrameRequest[],
      opts: RenderStillsOptions = {},
    ): Promise<RenderStillsResult> {
      const stillsDir = opts.outDir ?? path.join(project.projectDir, "stills");
      fs.mkdirSync(stillsDir, { recursive: true });
      const stills = frames.map((req) => {
        const filePath = path.join(stillsDir, req.fileName);
        fs.writeFileSync(filePath, pngBytes);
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
        stills,
      };
    },
    async render(
      project: RenderProjectInput,
      opts: RenderVideoOptions = {},
    ): Promise<RenderVideoResult> {
      const totalFrames = Math.max(1, project.wordsJson.totalFrames);
      const chunkSize = opts.chunkSize ?? 30;
      const totalChunks = Math.ceil(totalFrames / chunkSize);
      const outMp4Path = opts.outMp4Path ?? path.join(project.projectDir, "out.mp4");
      const framesDir = path.join(project.projectDir, "render", "frames");
      const qaReportPath = path.join(project.projectDir, "render", "qa-report.json");
      fs.mkdirSync(framesDir, { recursive: true });

      opts.onProgress?.({
        phase: "frames",
        completedFrames: Math.floor(totalFrames / 2),
        totalFrames,
        chunkIndex: 0,
        totalChunks,
        fpsEstimate: 60,
      });

      fs.mkdirSync(path.dirname(outMp4Path), { recursive: true });
      fs.writeFileSync(outMp4Path, mp4Stub);

      const result: RenderVideoResult = {
        ok: true,
        engine: "mock-test-engine",
        outMp4Path,
        framesDir,
        qaReportPath,
        width: project.width,
        height: project.height,
        fps: project.fps,
        totalFrames,
        chunkSize,
        totalChunks,
        chunksRendered: totalChunks,
        chunksReused: 0,
        usesHardwareGpu: true,
        glVendor: "TestVendor",
        glRenderer: "TestRenderer",
        captureElapsedSec: 0.05,
        encodeElapsedSec: 0.05,
        totalElapsedSec: 0.1,
        captureFps: 120,
        deterministicCheck: { frame: 0, hashA: sha, hashB: sha, match: true },
        videoQa: {
          ok: true,
          width: project.width,
          height: project.height,
          fps: project.fps,
          pixFmt: "yuv420p",
          videoDurationSec: totalFrames / project.fps,
          audioDurationSec: totalFrames / project.fps,
          avDriftSec: 0,
          hasAudio: true,
          audioSampleRate: 48000,
          estimatedFrames: totalFrames,
          blackDropouts: 0,
          issues: [],
        },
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
      updateJobState(project.projectDir, "done", null);
      opts.onProgress?.({
        phase: "qa",
        completedFrames: totalFrames,
        totalFrames,
        chunkIndex: totalChunks - 1,
        totalChunks,
        fpsEstimate: 60,
      });
      return result;
    },
  };
}

const tempDirs: string[] = [];

function makeTempProjectsDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meocam-m5-server-"));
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

async function waitForCondition(check: () => Promise<boolean>, timeoutMs = 8000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error("Timed out waiting for async job condition");
}

describe("M5 Local Studio Fastify Server", () => {
  it("enforces Section 12 Host, Origin, path confinement, and secret non-disclosure", async () => {
    const projectsRoot = makeTempProjectsDir();
    const prevKey = process.env["GEMINI_API_KEY"];
    process.env["GEMINI_API_KEY"] = "secret-do-not-leak-12345";

    const { app } = await createStudioServer({
      workspaceRoot: WORKSPACE_ROOT,
      projectsRoot,
      allowPreviewHosts: false,
    });

    try {
      // Valid localhost Host succeeds
      const healthOk = await app.inject({
        method: "GET",
        url: "/health",
        headers: { host: "127.0.0.1:4310" },
      });
      expect(healthOk.statusCode).toBe(200);
      expect(healthOk.json()).toMatchObject({ ok: true, milestone: "M8" });

      // Forged Host header rejected (DNS rebinding protection)
      const forgedHost = await app.inject({
        method: "GET",
        url: "/api/projects",
        headers: { host: "evil.example.com" },
      });
      expect(forgedHost.statusCode).toBe(403);

      // Cross-origin Origin header rejected (CSRF protection)
      const crossOrigin = await app.inject({
        method: "POST",
        url: "/api/validate",
        headers: {
          host: "127.0.0.1:4310",
          origin: "https://attacker.example.com",
        },
        payload: { sourceMd: "# test" },
      });
      expect(crossOrigin.statusCode).toBe(403);

      // Same-origin localhost passes
      const sameOrigin = await app.inject({
        method: "POST",
        url: "/api/validate",
        headers: {
          host: "127.0.0.1:4310",
          origin: "http://127.0.0.1:4310",
        },
        payload: { sourceMd: "invalid" },
      });
      expect(sameOrigin.statusCode).toBe(200);

      // Path traversal on slug or media subpath rejected
      const traversalSlug = await app.inject({
        method: "GET",
        url: "/api/projects/..%2Fetc/media/passwd",
        headers: { host: "127.0.0.1:4310" },
      });
      expect([400, 403, 404]).toContain(traversalSlug.statusCode);

      const created = await app.inject({
        method: "POST",
        url: "/api/projects",
        headers: { host: "127.0.0.1:4310" },
        payload: { fromExampleSkill: "cartoon-3d" },
      });
      expect(created.statusCode).toBe(201);
      const slug = (created.json() as { slug: string }).slug;

      const traversalSubpath = await app.inject({
        method: "GET",
        url: `/api/projects/${slug}/media/..%2F..%2Fpackage.json`,
        headers: { host: "127.0.0.1:4310" },
      });
      expect([400, 403, 404]).toContain(traversalSubpath.statusCode);

      // GEMINI_API_KEY never appears in /api/settings response
      const settingsRes = await app.inject({
        method: "GET",
        url: "/api/settings",
        headers: { host: "127.0.0.1:4310" },
      });
      expect(settingsRes.statusCode).toBe(200);
      expect(settingsRes.body).not.toContain("secret-do-not-leak-12345");
      expect((settingsRes.json() as { hasGeminiKey: boolean }).hasGeminiKey).toBe(true);
    } finally {
      await app.close();
      if (prevKey === undefined) {
        delete process.env["GEMINI_API_KEY"];
      } else {
        process.env["GEMINI_API_KEY"] = prevKey;
      }
    }
  });

  it("supports full project CRUD, guide export, draft validation, optimistic locking, and approvals", async () => {
    const projectsRoot = makeTempProjectsDir();
    const { app } = await createStudioServer({
      workspaceRoot: WORKSPACE_ROOT,
      projectsRoot,
      allowPreviewHosts: false,
    });
    const headers = { host: "127.0.0.1:4310" };

    try {
      // Skills & Channels
      const skillsRes = await app.inject({ method: "GET", url: "/api/skills", headers });
      expect(skillsRes.statusCode).toBe(200);
      const skills = (skillsRes.json() as { skills: Array<{ id: string; enabled: boolean }> }).skills;
      expect(skills.some((s) => s.id === "cartoon-3d" && s.enabled)).toBe(true);

      const channelsRes = await app.inject({ method: "GET", url: "/api/channels", headers });
      expect(channelsRes.statusCode).toBe(200);

      // Export Vietnamese Guide
      const guideRes = await app.inject({
        method: "GET",
        url: "/api/guide?skill=cartoon-3d&channel=meo-cam",
        headers,
      });
      expect(guideRes.statusCode).toBe(200);
      expect((guideRes.json() as { guide: string }).guide).toContain("cartoon-3d");

      // Validate broken markdown returns line errors + copyErrorsText
      const badValidate = await app.inject({
        method: "POST",
        url: "/api/validate",
        headers,
        payload: {
          sourceMd: "---\ntitle: Test lỗi\nskill: cartoon-3d\nchannel: meo-cam\n---\n\n## s1 · scene: bedrom · camera: wide · actor: meo\nmeo: Xin chào!",
        },
      });
      expect(badValidate.statusCode).toBe(200);
      const badJson = badValidate.json() as { ok: boolean; errors: unknown[]; copyErrorsText: string };
      expect(badJson.ok).toBe(false);
      expect(badJson.errors.length).toBeGreaterThan(0);
      expect(badJson.copyErrorsText).toContain("bedroom");

      // Create from example
      const createRes = await app.inject({
        method: "POST",
        url: "/api/projects",
        headers,
        payload: { fromExampleSkill: "cartoon-3d" },
      });
      expect(createRes.statusCode).toBe(201);
      const detail = createRes.json() as { slug: string; sourceMd: string; job: { version: number } };
      const slug = detail.slug;

      // Save updated Vietnamese script with matching expectedVersion
      const updatedMd = detail.sourceMd.replace("muộn học rồi!", "muộn học rồi năm 2026!");
      const saveOk = await app.inject({
        method: "PUT",
        url: `/api/projects/${slug}/script`,
        headers,
        payload: { sourceMd: updatedMd, expectedVersion: detail.job.version },
      });
      expect(saveOk.statusCode).toBe(200);
      const savedDetail = saveOk.json() as { job: { version: number }; sourceMd: string };
      expect(savedDetail.job.version).toBeGreaterThan(detail.job.version);
      expect(savedDetail.sourceMd).toContain("muộn học rồi năm 2026!");

      // Stale expectedVersion triggers 409 Conflict
      const saveConflict = await app.inject({
        method: "PUT",
        url: `/api/projects/${slug}/script`,
        headers,
        payload: { sourceMd: updatedMd, expectedVersion: detail.job.version },
      });
      expect(saveConflict.statusCode).toBe(409);

      // Approve all stills & approve character
      const approveStills = await app.inject({
        method: "POST",
        url: `/api/projects/${slug}/stills/approve-all`,
        headers,
      });
      expect(approveStills.statusCode).toBe(200);

      const approveChar = await app.inject({
        method: "POST",
        url: "/api/characters/meo/approval",
        headers,
        payload: { approved: true, note: "Duyệt tạo hình M5" },
      });
      expect(approveChar.statusCode).toBe(200);

      // Duplicate & Delete
      const dupRes = await app.inject({
        method: "POST",
        url: `/api/projects/${slug}/duplicate`,
        headers,
      });
      expect(dupRes.statusCode).toBe(201);
      const dupSlug = (dupRes.json() as { slug: string }).slug;
      expect(dupSlug).not.toBe(slug);

      const delRes = await app.inject({
        method: "DELETE",
        url: `/api/projects/${dupSlug}`,
        headers,
      });
      expect(delRes.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });

  it("executes voice, stills, and render jobs and streams MP4 with HTTP Range 206", async () => {
    const projectsRoot = makeTempProjectsDir();
    const { app } = await createStudioServer({
      workspaceRoot: WORKSPACE_ROOT,
      projectsRoot,
      allowPreviewHosts: false,
      ttsProviderFactory: () => createSyntheticAudioProviders(),
      renderEngineFactory: () => createFakeRenderEngine(),
    });
    const headers = { host: "127.0.0.1:4310" };

    try {
      const created = await app.inject({
        method: "POST",
        url: "/api/projects",
        headers,
        payload: { fromExampleSkill: "cartoon-3d" },
      });
      const slug = (created.json() as { slug: string }).slug;

      // 1. Voice job
      const voiceRes = await app.inject({
        method: "POST",
        url: `/api/projects/${slug}/jobs/voice`,
        headers,
        payload: { fakeAudio: true },
      });
      expect(voiceRes.statusCode).toBe(202);

      await waitForCondition(async () => {
        const res = await app.inject({ method: "GET", url: `/api/projects/${slug}`, headers });
        const json = res.json() as { activeJob: { running: boolean } | null; words: unknown };
        return !json.activeJob?.running && Boolean(json.words);
      });

      // 2. Stills job
      const stillsRes = await app.inject({
        method: "POST",
        url: `/api/projects/${slug}/jobs/stills`,
        headers,
        payload: { fakeAudio: true },
      });
      expect(stillsRes.statusCode).toBe(202);

      await waitForCondition(async () => {
        const res = await app.inject({ method: "GET", url: `/api/projects/${slug}`, headers });
        const json = res.json() as { activeJob: { running: boolean } | null; stills: Array<{ exists: boolean }> };
        return !json.activeJob?.running && json.stills.some((s) => s.exists);
      });

      // 3. Render job
      const renderRes = await app.inject({
        method: "POST",
        url: `/api/projects/${slug}/jobs/render`,
        headers,
        payload: { fakeAudio: true, chunkSize: 30, resume: true },
      });
      expect(renderRes.statusCode).toBe(202);

      await waitForCondition(async () => {
        const res = await app.inject({ method: "GET", url: `/api/projects/${slug}`, headers });
        const json = res.json() as {
          activeJob: { running: boolean } | null;
          outMp4Url: string | null;
          status: { state: string };
        };
        return !json.activeJob?.running && Boolean(json.outMp4Url) && json.status.state === "done";
      });

      // 4. Verify out.mp4 supports full 200 and Range 206 streaming
      const fullVideo = await app.inject({
        method: "GET",
        url: `/api/projects/${slug}/media/out.mp4`,
        headers,
      });
      expect(fullVideo.statusCode).toBe(200);
      expect(fullVideo.headers["accept-ranges"]).toBe("bytes");

      const rangeVideo = await app.inject({
        method: "GET",
        url: `/api/projects/${slug}/media/out.mp4`,
        headers: { ...headers, range: "bytes=0-255" },
      });
      expect(rangeVideo.statusCode).toBe(206);
      expect(rangeVideo.headers["content-range"]).toMatch(/^bytes 0-255\/\d+$/);
      expect(rangeVideo.rawPayload.length).toBe(256);
    } finally {
      await app.close();
    }
  }, 25_000);

  it("marks crashed rendering projects as interrupted on startup and auto-increments port on collision", async () => {
    const projectsRoot = makeTempProjectsDir();
    const { app: firstApp } = await createStudioServer({
      workspaceRoot: WORKSPACE_ROOT,
      projectsRoot,
      allowPreviewHosts: false,
    });
    const headers = { host: "127.0.0.1:4310" };
    const created = await firstApp.inject({
      method: "POST",
      url: "/api/projects",
      headers,
      payload: { fromExampleSkill: "cartoon-3d" },
    });
    const slug = (created.json() as { slug: string }).slug;
    await firstApp.close();

    // Simulate a crashed render with a dead PID lock
    const projDir = path.join(projectsRoot, slug);
    const jobPath = path.join(projDir, "job.json");
    const job = JSON.parse(fs.readFileSync(jobPath, "utf8")) as Record<string, unknown>;
    job["state"] = "rendering";
    writeJsonAtomic(jobPath, job);
    fs.writeFileSync(
      path.join(projDir, PROJECT_LOCK_FILE),
      JSON.stringify({ pid: 9999999, acquiredAt: new Date().toISOString() }),
      "utf8",
    );

    // Start fresh server -> startup recovery must mark it interrupted
    const { app: secondApp } = await createStudioServer({
      workspaceRoot: WORKSPACE_ROOT,
      projectsRoot,
      allowPreviewHosts: false,
    });
    try {
      const detail = await secondApp.inject({
        method: "GET",
        url: `/api/projects/${slug}`,
        headers,
      });
      expect(detail.statusCode).toBe(200);
      expect((detail.json() as { status: { state: string } }).status.state).toBe("interrupted");
    } finally {
      await secondApp.close();
    }

    // Verify startStudioServer auto-increments port on EADDRINUSE
    const s1 = await startStudioServer({
      workspaceRoot: WORKSPACE_ROOT,
      projectsRoot,
      host: "127.0.0.1",
      port: 0,
    });
    try {
      const s2 = await startStudioServer({
        workspaceRoot: WORKSPACE_ROOT,
        projectsRoot,
        host: "127.0.0.1",
        port: s1.port,
      });
      try {
        expect(s2.port).toBeGreaterThan(s1.port);
      } finally {
        await s2.app.close();
      }
    } finally {
      await s1.app.close();
    }
  });

  it("serves M7 /api/gemini/generate with strict missing-key 503 and fake-provider repair + project creation", async () => {
    const projectsRoot = makeTempProjectsDir();
    const prevKey = process.env["GEMINI_API_KEY"];
    delete process.env["GEMINI_API_KEY"];
    const headers = { host: "127.0.0.1:4310" };

    // 1. Without key and without injected provider -> returns 503 cleanly (never fakes output)
    const { app: noKeyApp } = await createStudioServer({
      workspaceRoot: WORKSPACE_ROOT,
      projectsRoot,
      allowPreviewHosts: false,
    });
    try {
      const emptyIdea = await noKeyApp.inject({
        method: "POST",
        url: "/api/gemini/generate",
        headers,
        payload: { idea: "   " },
      });
      expect(emptyIdea.statusCode).toBe(400);

      const missingKeyRes = await noKeyApp.inject({
        method: "POST",
        url: "/api/gemini/generate",
        headers,
        payload: { idea: "Vì sao mèo thích hộp giấy?", skillId: "stickman" },
      });
      expect(missingKeyRes.statusCode).toBe(503);
      expect((missingKeyRes.json() as { code: string }).code).toBe("MISSING_API_KEY");
    } finally {
      await noKeyApp.close();
      if (prevKey !== undefined) process.env["GEMINI_API_KEY"] = prevKey;
    }

    // 2. With injected fake provider -> repairs round-0 typo on round 1 and creates valid project
    let calls = 0;
    const { app: mockApp } = await createStudioServer({
      workspaceRoot: WORKSPACE_ROOT,
      projectsRoot,
      allowPreviewHosts: false,
      llmProviderFactory: () => ({
        name: "fake-server-gemini",
        async generateJson(req) {
          calls += 1;
          const scene = calls === 1 ? "unknown_scene_xyz" : "whiteboard";
          return {
            model: req.model,
            retryCount: 0,
            rawText: JSON.stringify({
              title: "Mèo và hộp giấy",
              shots: [
                {
                  title: "Khám phá hộp giấy",
                  scene,
                  camera: "wide",
                  actors: [{ id: "meo", slot: "center", action: "wave", emotion: "happy" }],
                  dialogue: [{ speaker: "meo", text: "Vì sao mèo nào cũng mê hộp giấy nhỉ?" }],
                },
                {
                  title: "Giải thích ngắn gọn",
                  scene: "street",
                  camera: "closeup",
                  actors: [{ id: "ban", slot: "center", action: "point", emotion: "calm" }],
                  dialogue: [{ speaker: "ban", text: "Vì hộp giấy kín đáo, ấm áp và cực kỳ an toàn đó!" }],
                },
              ],
            }),
          };
        },
      }),
    });

    try {
      const genRes = await mockApp.inject({
        method: "POST",
        url: "/api/gemini/generate",
        headers,
        payload: {
          idea: "Vì sao mèo thích nằm trong hộp giấy?",
          skillId: "stickman",
          channelId: "meo-cam",
          useCache: false,
          createProject: true,
        },
      });
      expect(genRes.statusCode).toBe(200);
      const body = genRes.json() as {
        ok: boolean;
        repairsUsed: number;
        sourceMd: string;
        project: { slug: string; validation: { ok: boolean } } | null;
      };
      expect(body.ok).toBe(true);
      expect(body.repairsUsed).toBe(1);
      expect(body.sourceMd).toContain("skill: stickman");
      expect(body.project?.slug).toBeTruthy();
      expect(body.project?.validation.ok).toBe(true);
    } finally {
      await mockApp.close();
    }
  });
});
