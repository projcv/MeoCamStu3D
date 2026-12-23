import fs from "node:fs";
import path from "node:path";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { LlmError } from "@meocam/llm";
import { resolveSharedSceneAsset } from "@meocam/shared-scene";
import {
  isAllowedHost,
  isAllowedOrigin,
  resolveConfinedProjectDir,
  resolveConfinedSubpath,
} from "./security.ts";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  StudioService,
  type StudioSseEvent,
  type StudioServiceOptions,
} from "./studio-service.ts";

export interface CreateStudioServerOptions extends StudioServiceOptions {
  allowPreviewHosts?: boolean | undefined;
  webDistDir?: string | undefined;
}

const MIME_MAP: Record<string, string> = {
  ".mp4": "video/mp4",
  ".wav": "audio/wav",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".json": "application/json; charset=utf-8",
  ".log": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".svg": "image/svg+xml",
};

function sendMediaFileWithRange(req: FastifyRequest, reply: FastifyReply, filePath: string): void {
  if (!fs.existsSync(filePath)) {
    reply.code(404).send({ error: "File not found" });
    return;
  }
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) {
    reply.code(404).send({ error: "File not found" });
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_MAP[ext] ?? "application/octet-stream";
  const rangeHeader = req.headers.range;

  reply.header("Accept-Ranges", "bytes");
  reply.header("Cache-Control", "no-store");

  if (rangeHeader && /^bytes=\d*-\d*$/.test(rangeHeader)) {
    const [startStr, endStr] = rangeHeader.replace(/^bytes=/, "").split("-");
    const start = startStr ? Number.parseInt(startStr, 10) : 0;
    const end = endStr ? Math.min(Number.parseInt(endStr, 10), stat.size - 1) : stat.size - 1;
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= stat.size) {
      reply.code(416).header("Content-Range", `bytes */${stat.size}`).send();
      return;
    }
    const chunkSize = end - start + 1;
    reply
      .code(206)
      .header("Content-Range", `bytes ${start}-${end}/${stat.size}`)
      .header("Content-Length", String(chunkSize))
      .type(contentType)
      .send(fs.createReadStream(filePath, { start, end }));
    return;
  }

  reply.header("Content-Length", String(stat.size)).type(contentType).send(fs.createReadStream(filePath));
}

function handleServiceError(err: unknown, reply: FastifyReply) {
  if (err instanceof LlmError) {
    return reply.code(err.statusCode).send({
      error: err.message,
      code: err.code,
      hint: err.hint,
    });
  }
  if (err instanceof NotFoundError) {
    return reply.code(404).send({ error: err.message });
  }
  if (err instanceof ConflictError) {
    return reply.code(409).send({ error: err.message, currentVersion: err.currentVersion });
  }
  if (err instanceof BadRequestError) {
    return reply.code(400).send({ error: err.message });
  }
  const message = err instanceof Error ? err.message : String(err);
  return reply.code(500).send({ error: message });
}

export async function createStudioServer(
  opts: CreateStudioServerOptions,
): Promise<{ app: FastifyInstance; service: StudioService }> {
  const service = new StudioService(opts);
  const allowPreviewHosts =
    opts.allowPreviewHosts ??
    (process.env["MEOCAM_ALLOW_PREVIEW_HOST"] === "1" || process.env["PORT"] === "3000");

  const app = Fastify({
    logger: false,
    bodyLimit: 4 * 1024 * 1024,
  });

  // Section 12 Security: Check Host and Origin on ALL requests
  app.addHook("onRequest", async (req, reply) => {
    const hostHeader = req.headers.host;
    const originHeader = req.headers.origin;
    const policy = { allowPreviewHosts };

    if (!isAllowedHost(hostHeader, policy)) {
      reply.code(403).send({ error: "Forbidden host header" });
      return reply;
    }
    if (!isAllowedOrigin(originHeader, hostHeader, policy)) {
      reply.code(403).send({ error: "Forbidden cross-origin request" });
      return reply;
    }
  });

  // --- Health ---
  app.get("/health", async () => ({
    ok: true,
    milestone: "M8",
    app: "Méo Cam Studio",
  }));

  // --- Local scene assets for the sandboxed 9:16 preview iframe ---
  app.get("/studio-assets/*", async (req, reply) => {
    const wildcard = (req.params as { "*": string })["*"] ?? "";
    const virtualUrl = `http://meocam.local/${wildcard}`;
    const resolved = resolveSharedSceneAsset(virtualUrl, service.workspaceRoot);
    if (!resolved.allowed || !resolved.filePath || !resolved.contentType) {
      return reply.code(404).send({ error: "Asset not found" });
    }
    let body: Buffer | string = fs.readFileSync(resolved.filePath);
    // Rewrite http://meocam.local/ or root-relative skill asset paths inside HTML/MJS for live browser iframe preview
    if (
      resolved.contentType.includes("text/html") ||
      resolved.contentType.includes("javascript")
    ) {
      const text = body
        .toString("utf8")
        .replaceAll("http://meocam.local/", "/studio-assets/")
        .replaceAll('"/vendor/', '"/studio-assets/vendor/')
        .replaceAll('"/shared-scene/', '"/studio-assets/shared-scene/')
        .replaceAll('"/fonts/', '"/studio-assets/fonts/')
        .replaceAll('"/skill/', '"/studio-assets/skill/')
        .replaceAll("'/vendor/", "'/studio-assets/vendor/")
        .replaceAll("'/shared-scene/", "'/studio-assets/shared-scene/")
        .replaceAll("'/fonts/", "'/studio-assets/fonts/")
        .replaceAll("'/skill/", "'/studio-assets/skill/");
      body = text;
    }
    return reply.header("Cache-Control", "no-store").type(resolved.contentType).send(body);
  });

  // --- Skills, Channels, Guide, Validate ---
  app.get("/api/skills", async () => ({ skills: service.listSkillsSummary() }));
  app.get("/api/channels", async () => ({ channels: service.listChannelsSummary() }));

  app.get("/api/guide", async (req, reply) => {
    try {
      const q = req.query as { skill?: string; channel?: string };
      return service.exportGuide(q.skill || "cartoon-3d", q.channel || "meo-cam");
    } catch (err) {
      return handleServiceError(err, reply);
    }
  });

  app.post("/api/validate", async (req, reply) => {
    try {
      const body = (req.body ?? {}) as { sourceMd?: unknown };
      if (typeof body.sourceMd !== "string") {
        throw new BadRequestError("Thiếu trường sourceMd dạng chuỗi.");
      }
      const { result, copyErrorsText } = service.validateDraft(body.sourceMd);
      return {
        ok: result.ok,
        errors: result.errors,
        warnings: result.warnings,
        stats: result.stats,
        bundle: result.bundle,
        copyErrorsText,
      };
    } catch (err) {
      return handleServiceError(err, reply);
    }
  });

  // --- Optional Gemini Mode (M7, strictly server-side API key) ---
  app.post("/api/gemini/generate", async (req, reply) => {
    try {
      const body = (req.body ?? {}) as {
        idea?: unknown;
        skillId?: unknown;
        channelId?: unknown;
        useCache?: unknown;
        createProject?: unknown;
      };
      if (typeof body.idea !== "string" || !body.idea.trim()) {
        throw new BadRequestError("Vui lòng nhập ý tưởng video (chuỗi không rỗng).");
      }
      if (body.idea.trim().length > 1000) {
        throw new BadRequestError("Ý tưởng video quá dài (tối đa 1000 ký tự).");
      }

      const result = await service.generateFromIdea({
        idea: body.idea,
        skillId: typeof body.skillId === "string" && body.skillId.trim() ? body.skillId.trim() : undefined,
        channelId: typeof body.channelId === "string" && body.channelId.trim() ? body.channelId.trim() : undefined,
        useCache: typeof body.useCache === "boolean" ? body.useCache : true,
        createProject: typeof body.createProject === "boolean" ? body.createProject : false,
      });

      if (!result.ok) {
        return reply.code(422).send({
          ok: false,
          error: `Gemini chưa tạo được kịch bản hợp lệ sau ${result.repairsUsed} vòng sửa lỗi.`,
          model: result.model,
          skillId: result.skillId,
          channelId: result.channelId,
          sourceMd: result.sourceMd,
          errors: result.errors,
          warnings: result.warnings,
          copyErrorsText: result.copyErrorsText,
          roundsUsed: result.roundsUsed,
          repairsUsed: result.repairsUsed,
          cached: result.cached,
        });
      }

      return {
        ok: true,
        model: result.model,
        skillId: result.skillId,
        channelId: result.channelId,
        sourceMd: result.sourceMd,
        stats: result.stats,
        warnings: result.warnings,
        roundsUsed: result.roundsUsed,
        repairsUsed: result.repairsUsed,
        cached: result.cached,
        project: result.project ?? null,
      };
    } catch (err) {
      return handleServiceError(err, reply);
    }
  });

  // --- Characters ---
  app.get("/api/characters", async (req, reply) => {
    try {
      const q = req.query as { channel?: string };
      return { characters: service.getCharactersOverview(q.channel || "meo-cam") };
    } catch (err) {
      return handleServiceError(err, reply);
    }
  });

  app.post("/api/characters/:id/approval", async (req, reply) => {
    try {
      const { id } = req.params as { id: string };
      const body = (req.body ?? {}) as { approved?: unknown; note?: unknown; channel?: unknown };
      if (typeof body.approved !== "boolean") {
        throw new BadRequestError("Thiếu trường approved (boolean).");
      }
      const characters = service.setCharacterApproval(
        id,
        body.approved,
        typeof body.note === "string" ? body.note : undefined,
        typeof body.channel === "string" ? body.channel : "meo-cam",
      );
      return { characters };
    } catch (err) {
      return handleServiceError(err, reply);
    }
  });

  app.get("/api/characters/:id/sheet", async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!/^[a-z0-9_-]+$/i.test(id)) {
      return reply.code(400).send({ error: "Invalid character id" });
    }
    const sheetPath = service.findCharacterSheetPath(id);
    if (!sheetPath) {
      return reply.code(404).send({ error: "Character sheet not generated yet" });
    }
    sendMediaFileWithRange(req, reply, sheetPath);
    return reply;
  });

  // --- Settings & System Check ---
  app.get("/api/settings", async () => service.getSettings());

  app.put("/api/settings", async (req, reply) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const patch: Partial<{
        theme: "light" | "dark";
        defaultSkill: string;
        defaultChannel: string;
        defaultVoice: string;
        chunkSize: number;
        useFakeAudio: boolean;
      }> = {};
      if (body["theme"] === "dark" || body["theme"] === "light") patch.theme = body["theme"];
      if (typeof body["defaultSkill"] === "string") patch.defaultSkill = body["defaultSkill"];
      if (typeof body["defaultChannel"] === "string") patch.defaultChannel = body["defaultChannel"];
      if (typeof body["defaultVoice"] === "string") patch.defaultVoice = body["defaultVoice"];
      if (typeof body["chunkSize"] === "number") patch.chunkSize = body["chunkSize"];
      if (typeof body["useFakeAudio"] === "boolean") patch.useFakeAudio = body["useFakeAudio"];
      return service.saveSettings(patch);
    } catch (err) {
      return handleServiceError(err, reply);
    }
  });

  app.post("/api/system-check", async (_req, reply) => {
    try {
      const report = await service.runSystemCheck();
      return report;
    } catch (err) {
      return handleServiceError(err, reply);
    }
  });

  // --- Projects CRUD ---
  app.get("/api/projects", async () => ({
    projects: service.listProjects(),
  }));

  app.post("/api/projects", async (req, reply) => {
    try {
      const body = (req.body ?? {}) as { sourceMd?: unknown; title?: unknown; fromExampleSkill?: unknown };
      if (typeof body.fromExampleSkill === "string" && body.fromExampleSkill.trim()) {
        const created = service.createProjectFromExample(body.fromExampleSkill.trim());
        return reply.code(201).send(created);
      }
      if (typeof body.sourceMd !== "string") {
        throw new BadRequestError("Thiếu trường sourceMd.");
      }
      const created = service.createProject({
        sourceMd: body.sourceMd,
        title: typeof body.title === "string" ? body.title : undefined,
      });
      return reply.code(201).send(created);
    } catch (err) {
      return handleServiceError(err, reply);
    }
  });

  app.get("/api/projects/:slug", async (req, reply) => {
    try {
      const { slug } = req.params as { slug: string };
      return service.getProjectDetail(slug);
    } catch (err) {
      return handleServiceError(err, reply);
    }
  });

  app.put("/api/projects/:slug/script", async (req, reply) => {
    try {
      const { slug } = req.params as { slug: string };
      const body = (req.body ?? {}) as { sourceMd?: unknown; expectedVersion?: unknown };
      if (typeof body.sourceMd !== "string") {
        throw new BadRequestError("Thiếu trường sourceMd.");
      }
      return service.saveProjectScript(slug, {
        sourceMd: body.sourceMd,
        expectedVersion: typeof body.expectedVersion === "number" ? body.expectedVersion : undefined,
      });
    } catch (err) {
      return handleServiceError(err, reply);
    }
  });

  app.post("/api/projects/:slug/duplicate", async (req, reply) => {
    try {
      const { slug } = req.params as { slug: string };
      const created = service.duplicateProject(slug);
      return reply.code(201).send(created);
    } catch (err) {
      return handleServiceError(err, reply);
    }
  });

  app.delete("/api/projects/:slug", async (req, reply) => {
    try {
      const { slug } = req.params as { slug: string };
      return service.deleteProject(slug);
    } catch (err) {
      return handleServiceError(err, reply);
    }
  });

  app.post("/api/projects/:slug/open-folder", async (req, reply) => {
    try {
      const { slug } = req.params as { slug: string };
      return service.openProjectFolder(slug);
    } catch (err) {
      return handleServiceError(err, reply);
    }
  });

  // --- Stills Approvals ---
  app.post("/api/projects/:slug/stills/approve-all", async (req, reply) => {
    try {
      const { slug } = req.params as { slug: string };
      return service.approveAllStills(slug);
    } catch (err) {
      return handleServiceError(err, reply);
    }
  });

  app.post("/api/projects/:slug/stills/:shotId/approval", async (req, reply) => {
    try {
      const { slug, shotId } = req.params as { slug: string; shotId: string };
      const body = (req.body ?? {}) as { status?: unknown; note?: unknown };
      if (body.status !== "pending" && body.status !== "approved" && body.status !== "flagged") {
        throw new BadRequestError("Trạng thái duyệt hình phải là pending, approved hoặc flagged.");
      }
      return service.saveStillApproval(
        slug,
        shotId,
        body.status,
        typeof body.note === "string" ? body.note : undefined,
      );
    } catch (err) {
      return handleServiceError(err, reply);
    }
  });

  // --- Pipeline Job Actions (Voice / Stills / Render / Cancel) ---
  app.post("/api/projects/:slug/jobs/voice", async (req, reply) => {
    try {
      const { slug } = req.params as { slug: string };
      const body = (req.body ?? {}) as {
        regenerateLines?: unknown;
        voiceOverride?: unknown;
        fakeAudio?: unknown;
      };
      const regenerateLines = Array.isArray(body.regenerateLines)
        ? body.regenerateLines.filter((x): x is string => typeof x === "string")
        : undefined;
      const snap = service.startJob(slug, "voice", {
        regenerateLines,
        voiceOverride: typeof body.voiceOverride === "string" ? body.voiceOverride : undefined,
        fakeAudio: typeof body.fakeAudio === "boolean" ? body.fakeAudio : undefined,
      });
      return reply.code(202).send({ job: snap });
    } catch (err) {
      return handleServiceError(err, reply);
    }
  });

  app.post("/api/projects/:slug/jobs/stills", async (req, reply) => {
    try {
      const { slug } = req.params as { slug: string };
      const body = (req.body ?? {}) as { fakeAudio?: unknown };
      const snap = service.startJob(slug, "stills", {
        fakeAudio: typeof body.fakeAudio === "boolean" ? body.fakeAudio : undefined,
      });
      return reply.code(202).send({ job: snap });
    } catch (err) {
      return handleServiceError(err, reply);
    }
  });

  app.post("/api/projects/:slug/jobs/render", async (req, reply) => {
    try {
      const { slug } = req.params as { slug: string };
      const body = (req.body ?? {}) as { chunkSize?: unknown; resume?: unknown; fakeAudio?: unknown };
      const snap = service.startJob(slug, "render", {
        chunkSize: typeof body.chunkSize === "number" ? body.chunkSize : undefined,
        resume: typeof body.resume === "boolean" ? body.resume : true,
        fakeAudio: typeof body.fakeAudio === "boolean" ? body.fakeAudio : undefined,
      });
      return reply.code(202).send({ job: snap });
    } catch (err) {
      return handleServiceError(err, reply);
    }
  });

  app.post("/api/projects/:slug/jobs/cancel", async (req, reply) => {
    try {
      const { slug } = req.params as { slug: string };
      return service.cancelJob(slug);
    } catch (err) {
      return handleServiceError(err, reply);
    }
  });

  // --- Live SSE Progress Stream ---
  app.get("/api/projects/:slug/events", async (req, reply) => {
    const { slug } = req.params as { slug: string };
    const projectDir = resolveConfinedProjectDir(service.projectsRoot, slug);
    if (!projectDir || !fs.existsSync(projectDir)) {
      return reply.code(404).send({ error: "Không tìm thấy dự án." });
    }

    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });

    const writeSse = (ev: StudioSseEvent) => {
      try {
        raw.write(`event: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`);
      } catch {
        // Ignore broken pipe
      }
    };

    const detail = service.getProjectDetail(slug);
    writeSse({
      type: "snapshot",
      timestamp: new Date().toISOString(),
      data: {
        state: detail.status.state,
        activeJob: detail.activeJob,
      },
    });

    const unsubscribe = service.subscribeEvents(slug, writeSse);
    const heartbeat = setInterval(() => {
      try {
        raw.write(": keepalive\n\n");
      } catch {
        clearInterval(heartbeat);
      }
    }, 15_000);

    req.raw.on("close", () => {
      clearInterval(heartbeat);
      unsubscribe();
    });

    return reply;
  });

  // --- Confined Project Media Serving (WAV, PNG stills, MP4 with HTTP Range) ---
  app.get("/api/projects/:slug/media/*", async (req, reply) => {
    const params = req.params as { slug: string; "*": string };
    const projectDir = resolveConfinedProjectDir(service.projectsRoot, params.slug);
    if (!projectDir) {
      return reply.code(400).send({ error: "Slug không hợp lệ." });
    }
    const targetPath = resolveConfinedSubpath(projectDir, params["*"] ?? "");
    if (!targetPath) {
      return reply.code(403).send({ error: "Đường dẫn tệp không được phép." });
    }
    sendMediaFileWithRange(req, reply, targetPath);
    return reply;
  });

  // --- Built Web UI Static Assets + SPA Fallback ---
  const webDistDir = opts.webDistDir ?? path.join(service.workspaceRoot, "apps", "web", "dist");
  if (fs.existsSync(path.join(webDistDir, "index.html"))) {
    await app.register(fastifyStatic, {
      root: webDistDir,
      prefix: "/",
      wildcard: false,
    });

    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith("/api/") || req.url.startsWith("/studio-assets/")) {
        return reply.code(404).send({ error: "Not found" });
      }
      return reply.sendFile("index.html");
    });
  }

  return { app, service };
}
