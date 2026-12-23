import { execFile } from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";
import {
  generateVideoFromIdea,
  getGeminiEnvStatus,
  type GenerateIdeaResult,
  type LlmProvider,
} from "@meocam/llm";
import {
  formatErrorsForAuthor,
  generateAuthorGuide,
  loadChannels,
  loadSkills,
  parseVideoMarkdown,
  type LoadedChannel,
  type LoadedSkill,
  type ParseResult,
} from "@meocam/parser";
import {
  acquireProjectLock,
  inspectProjectJob,
  materializeProjectFiles,
  PipelineCancelledError,
  readJsonIfExists,
  recoverInterruptedProjects,
  runAudioPipeline,
  updateJobState,
  writeFileAtomic,
  writeJsonAtomic,
  type AlignProvider,
  type ProjectStatusReport,
  type TtsProvider,
} from "@meocam/pipeline";
import {
  createRenderEngineForSkill,
  createSyntheticAudioProviders,
  RenderCancelledError,
  runProjectBuild,
  type RenderEngine,
  type RenderProgress,
  type RenderVideoResult,
} from "@meocam/render";
import {
  toSafeSlug,
  type JobJson,
  type ProjectJson,
  type SayJson,
  type ScriptJson,
  type ShotsJson,
  type WordsJson,
} from "@meocam/schema";
import { runDoctor, type DoctorReport } from "../../../scripts/lib/doctor-core.ts";
import { resolveConfinedProjectDir, resolveConfinedSubpath } from "./security.ts";

export interface StudioSettings {
  theme: "light" | "dark";
  defaultSkill: string;
  defaultChannel: string;
  defaultVoice: string;
  chunkSize: number;
  useFakeAudio: boolean;
}

export interface StillApprovalEntry {
  shotId: string;
  status: "pending" | "approved" | "flagged";
  note?: string | undefined;
  updatedAt: string;
}

export interface StillApprovalsFile {
  version: 1;
  shots: Record<string, StillApprovalEntry>;
}

export interface CharacterApprovalsFile {
  version: 1;
  characters: Record<string, { approved: boolean; note?: string | undefined; updatedAt: string }>;
}

export interface ActiveJobSnapshot {
  slug: string;
  kind: "voice" | "stills" | "render";
  running: boolean;
  phase: string;
  completedFrames: number;
  totalFrames: number;
  chunkIndex: number;
  totalChunks: number;
  fpsEstimate: number | null;
  startedAt: string;
  elapsedSec: number;
  etaSec: number | null;
  logs: string[];
}

export interface StudioSseEvent {
  type: "snapshot" | "log" | "progress" | "state" | "done" | "cancelled" | "error";
  timestamp: string;
  data: unknown;
}

interface ActiveJobRuntime {
  slug: string;
  kind: "voice" | "stills" | "render";
  controller: AbortController;
  startedAtMs: number;
  snapshot: ActiveJobSnapshot;
}

export interface ProjectSummaryItem {
  slug: string;
  title: string;
  skillId: string;
  skillVersion: string;
  channelId: string;
  state: string;
  jobVersion: number;
  updatedAt: string;
  shotCount: number;
  lineCount: number;
  durationSec: number;
  hasVoice: boolean;
  hasStills: boolean;
  hasOutMp4: boolean;
  resumable: boolean;
  completedChunks: number;
  totalChunks: number;
  thumbnailUrl: string | null;
  skillVersionWarning: string | null;
  activeJob: ActiveJobSnapshot | null;
}

export interface StudioServiceOptions {
  workspaceRoot: string;
  projectsRoot?: string | undefined;
  ttsProviderFactory?: ((fakeAudio: boolean) => { ttsProvider?: TtsProvider; alignProvider?: AlignProvider }) | undefined;
  renderEngineFactory?: (() => RenderEngine) | undefined;
  llmProviderFactory?: (() => LlmProvider) | undefined;
}

const DEFAULT_SETTINGS: StudioSettings = {
  theme: "light",
  defaultSkill: "cartoon-3d",
  defaultChannel: "meo-cam",
  defaultVoice: "",
  chunkSize: 300,
  useFakeAudio: false,
};

export class ConflictError extends Error {
  readonly currentVersion: number;
  constructor(message: string, currentVersion: number) {
    super(message);
    this.name = "ConflictError";
    this.currentVersion = currentVersion;
  }
}

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotFoundError";
  }
}

export class BadRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BadRequestError";
  }
}

function readLatestLogTail(projectDir: string, maxLines = 120): string[] {
  const logsDir = path.join(projectDir, "logs");
  if (!fs.existsSync(logsDir)) return [];
  const files = fs
    .readdirSync(logsDir)
    .filter((f) => f.endsWith(".log"))
    .sort();
  const latest = files[files.length - 1];
  if (!latest) return [];
  try {
    const raw = fs.readFileSync(path.join(logsDir, latest), "utf8");
    const lines = raw.split(/\r?\n/).filter(Boolean);
    return lines.slice(-maxLines);
  } catch {
    return [];
  }
}

function getFileMtimeMs(filePath: string): number {
  try {
    return fs.statSync(filePath).mtimeMs;
  } catch {
    return 0;
  }
}

export class StudioService {
  readonly workspaceRoot: string;
  readonly projectsRoot: string;
  private readonly settingsPath: string;
  private readonly activeJobs = new Map<string, ActiveJobRuntime>();
  private readonly events = new EventEmitter();
  private readonly ttsProviderFactory?: StudioServiceOptions["ttsProviderFactory"];
  private readonly renderEngineFactory?: StudioServiceOptions["renderEngineFactory"];
  private readonly llmProviderFactory?: StudioServiceOptions["llmProviderFactory"];

  constructor(opts: StudioServiceOptions) {
    this.workspaceRoot = path.resolve(opts.workspaceRoot);
    this.projectsRoot = path.resolve(opts.projectsRoot ?? path.join(this.workspaceRoot, "projects"));
    this.settingsPath = path.join(this.workspaceRoot, ".meocam-settings.json");
    this.ttsProviderFactory = opts.ttsProviderFactory;
    this.renderEngineFactory = opts.renderEngineFactory;
    this.llmProviderFactory = opts.llmProviderFactory;
    this.events.setMaxListeners(100);

    fs.mkdirSync(this.projectsRoot, { recursive: true });
    // Section 12: On startup, recover any stale running jobs as 'interrupted'
    const installedSkills = this.loadAllSkills();
    recoverInterruptedProjects(this.projectsRoot, { installedSkills });
  }

  loadAllSkills(): Record<string, LoadedSkill> {
    return loadSkills(path.join(this.workspaceRoot, "skills"));
  }

  loadAllChannels(): Record<string, LoadedChannel> {
    return loadChannels(path.join(this.workspaceRoot, "channels"));
  }

  getSettings(): StudioSettings & {
    projectsRoot: string;
    workspaceRoot: string;
    hasGeminiKey: boolean;
    geminiModelMain: string;
  } {
    const saved = readJsonIfExists<Partial<StudioSettings>>(this.settingsPath) ?? {};
    const merged: StudioSettings = {
      theme: saved.theme === "dark" ? "dark" : "light",
      defaultSkill: typeof saved.defaultSkill === "string" && saved.defaultSkill ? saved.defaultSkill : DEFAULT_SETTINGS.defaultSkill,
      defaultChannel: typeof saved.defaultChannel === "string" && saved.defaultChannel ? saved.defaultChannel : DEFAULT_SETTINGS.defaultChannel,
      defaultVoice: typeof saved.defaultVoice === "string" ? saved.defaultVoice : DEFAULT_SETTINGS.defaultVoice,
      chunkSize:
        typeof saved.chunkSize === "number" && Number.isInteger(saved.chunkSize) && saved.chunkSize >= 30
          ? saved.chunkSize
          : DEFAULT_SETTINGS.chunkSize,
      useFakeAudio: Boolean(saved.useFakeAudio),
    };
    const geminiEnv = getGeminiEnvStatus();
    return {
      ...merged,
      projectsRoot: this.projectsRoot,
      workspaceRoot: this.workspaceRoot,
      hasGeminiKey: geminiEnv.hasGeminiKey,
      geminiModelMain: geminiEnv.modelMain,
    };
  }

  saveSettings(patch: Partial<StudioSettings>): ReturnType<StudioService["getSettings"]> {
    const current = this.getSettings();
    const next: StudioSettings = {
      theme: patch.theme === "dark" || patch.theme === "light" ? patch.theme : current.theme,
      defaultSkill: typeof patch.defaultSkill === "string" && patch.defaultSkill.trim() ? patch.defaultSkill.trim() : current.defaultSkill,
      defaultChannel: typeof patch.defaultChannel === "string" && patch.defaultChannel.trim() ? patch.defaultChannel.trim() : current.defaultChannel,
      defaultVoice: typeof patch.defaultVoice === "string" ? patch.defaultVoice.trim() : current.defaultVoice,
      chunkSize:
        typeof patch.chunkSize === "number" && Number.isInteger(patch.chunkSize) && patch.chunkSize >= 30 && patch.chunkSize <= 1200
          ? patch.chunkSize
          : current.chunkSize,
      useFakeAudio: typeof patch.useFakeAudio === "boolean" ? patch.useFakeAudio : current.useFakeAudio,
    };
    writeJsonAtomic(this.settingsPath, next);
    return this.getSettings();
  }

  validateDraft(sourceMd: string): {
    result: ParseResult;
    copyErrorsText: string;
  } {
    const skills = this.loadAllSkills();
    const channels = this.loadAllChannels();
    const result = parseVideoMarkdown(sourceMd, { skills, channels });

    const defaultSkill = skills[result.bundle?.project.skillId ?? "cartoon-3d"] ?? skills["cartoon-3d"];
    const defaultChannel = channels[result.bundle?.project.channelId ?? "meo-cam"] ?? channels["meo-cam"];
    const catalog = defaultSkill?.enabled ? defaultSkill.catalog : undefined;
    const voices = defaultChannel ? Object.keys(defaultChannel.config.voices) : undefined;
    const copyErrorsText = formatErrorsForAuthor(result.errors, {
      catalog,
      voices,
      warnings: result.warnings,
    });
    return { result, copyErrorsText };
  }

  exportGuide(skillId: string, channelId: string): { skillId: string; channelId: string; guide: string } {
    const skills = this.loadAllSkills();
    const channels = this.loadAllChannels();
    const skill = skills[skillId];
    if (!skill || !skill.enabled) {
      throw new NotFoundError(`Skill '${skillId}' not found or disabled`);
    }
    const channel = channels[channelId];
    if (!channel) {
      throw new NotFoundError(`Channel '${channelId}' not found`);
    }
    const guide = generateAuthorGuide({ skill, channel });
    return { skillId, channelId, guide };
  }

  async generateFromIdea(input: {
    idea: string;
    skillId?: string | undefined;
    channelId?: string | undefined;
    useCache?: boolean | undefined;
    createProject?: boolean | undefined;
  }): Promise<GenerateIdeaResult & { project?: ReturnType<StudioService["getProjectDetail"]> | undefined }> {
    const result = await generateVideoFromIdea({
      idea: input.idea,
      workspaceRoot: this.workspaceRoot,
      skillId: input.skillId,
      channelId: input.channelId,
      maxRepairs: 2,
      useCache: input.useCache ?? true,
      provider: this.llmProviderFactory?.(),
    });

    if (result.ok && input.createProject) {
      const project = this.createProject({ sourceMd: result.sourceMd });
      return { ...result, project };
    }
    return result;
  }

  listSkillsSummary() {
    const skills = this.loadAllSkills();
    return Object.values(skills).map((s) => {
      if (!s.enabled) {
        return {
          id: s.id,
          enabled: false as const,
          name: s.id,
          version: "0.0.0",
          engine: "unknown",
          reason: s.reason,
          hasExample: false,
          catalog: null,
        };
      }
      return {
        id: s.id,
        enabled: true as const,
        name: s.manifest.name,
        version: s.manifest.version,
        engine: s.manifest.engine,
        aspect: s.manifest.aspect,
        duration: s.manifest.duration,
        needsVoice: s.manifest.needsVoice,
        hasExample: Boolean(s.exampleContent),
        catalog: s.catalog,
      };
    });
  }

  listChannelsSummary() {
    const channels = this.loadAllChannels();
    return Object.values(channels).map((c) => ({
      id: c.id,
      name: c.config.name,
      language: c.config.language,
      defaultSkill: c.config.defaultSkill,
      aspect: c.config.aspect,
      duration: c.config.duration,
      voices: c.config.voices,
      palette: c.palette,
      characters: Object.values(c.characters),
    }));
  }

  private getCharacterApprovalsPath(channelId: string): string {
    return path.join(this.workspaceRoot, "channels", channelId, "character-approvals.json");
  }

  findCharacterSheetPath(characterId: string): string | null {
    const candidates = [
      path.join(this.workspaceRoot, "channels", "meo-cam", "sheets", `character-sheet-${characterId}.png`),
      path.join(this.workspaceRoot, ".tmp", "m3b-check", "charsheets", `character-sheet-${characterId}.png`),
      path.join(this.workspaceRoot, ".tmp", "m3a-check", `character-sheet-${characterId}.png`),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
    return null;
  }

  getCharactersOverview(channelId = "meo-cam") {
    const channels = this.loadAllChannels();
    const channel = channels[channelId];
    if (!channel) {
      throw new NotFoundError(`Channel '${channelId}' not found`);
    }
    const approvals = readJsonIfExists<CharacterApprovalsFile>(this.getCharacterApprovalsPath(channelId));
    return Object.values(channel.characters).map((c) => {
      const sheetPath = this.findCharacterSheetPath(c.id);
      const approval = approvals?.characters[c.id];
      return {
        ...c,
        sheetAvailable: Boolean(sheetPath),
        sheetUrl: sheetPath ? `/api/characters/${encodeURIComponent(c.id)}/sheet?t=${Math.floor(getFileMtimeMs(sheetPath))}` : null,
        approved: Boolean(approval?.approved),
        approvalNote: approval?.note ?? "",
        approvedAt: approval?.updatedAt ?? null,
      };
    });
  }

  setCharacterApproval(characterId: string, approved: boolean, note?: string, channelId = "meo-cam") {
    const channels = this.loadAllChannels();
    const channel = channels[channelId];
    if (!channel || !channel.characters[characterId]) {
      throw new NotFoundError(`Character '${characterId}' not found in channel '${channelId}'`);
    }
    const filePath = this.getCharacterApprovalsPath(channelId);
    const existing = readJsonIfExists<CharacterApprovalsFile>(filePath) ?? { version: 1, characters: {} };
    existing.characters[characterId] = {
      approved,
      note: note?.trim() || undefined,
      updatedAt: new Date().toISOString(),
    };
    writeJsonAtomic(filePath, existing);
    return this.getCharactersOverview(channelId);
  }

  listProjects(): ProjectSummaryItem[] {
    if (!fs.existsSync(this.projectsRoot)) {
      return [];
    }
    const installedSkills = this.loadAllSkills();
    const entries = fs.readdirSync(this.projectsRoot, { withFileTypes: true });
    const items: ProjectSummaryItem[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const dir = resolveConfinedProjectDir(this.projectsRoot, entry.name);
      if (!dir) continue;
      if (!fs.existsSync(path.join(dir, "source.md")) && !fs.existsSync(path.join(dir, "project.json"))) {
        continue;
      }

      const status = inspectProjectJob(dir, { recover: false, installedSkills });
      const projectJson = readJsonIfExists<ProjectJson>(path.join(dir, "project.json"));
      const shotsJson = readJsonIfExists<ShotsJson>(path.join(dir, "shots.json"));
      const scriptJson = readJsonIfExists<ScriptJson>(path.join(dir, "script.json"));
      const wordsJson = readJsonIfExists<WordsJson>(path.join(dir, "audio", "words.json"));
      const stillsDir = path.join(dir, "stills");
      const firstShotId = shotsJson?.shots[0]?.id ?? "s1";
      const thumbPath = path.join(stillsDir, `shot-${firstShotId}.png`);
      const hasThumb = fs.existsSync(thumbPath);
      const hasStills =
        fs.existsSync(stillsDir) &&
        fs.readdirSync(stillsDir).some((f) => f.endsWith(".png"));

      const estDuration =
        wordsJson?.totalDurationSec ??
        Math.max(
          0,
          Number(
            (
              (scriptJson?.lines.reduce((acc, l) => acc + l.text.trim().split(/\s+/).length, 0) ?? 0) / 3.3 +
              (shotsJson?.shots.reduce((acc, s) => acc + (s.durationSec ?? 0), 0) ?? 0)
            ).toFixed(1),
          ),
        );

      const active = this.activeJobs.get(entry.name)?.snapshot ?? null;

      items.push({
        slug: entry.name,
        title: projectJson?.title ?? entry.name,
        skillId: projectJson?.skillId ?? "cartoon-3d",
        skillVersion: projectJson?.skillVersion ?? "1.0.0",
        channelId: projectJson?.channelId ?? "meo-cam",
        state: active ? (active.kind === "voice" ? "voicing" : active.kind === "render" ? "rendering" : "review_stills") : status.state,
        jobVersion: status.jobVersion,
        updatedAt: status.updatedAt ?? new Date(getFileMtimeMs(path.join(dir, "source.md")) || Date.now()).toISOString(),
        shotCount: shotsJson?.shots.length ?? 0,
        lineCount: scriptJson?.lines.length ?? 0,
        durationSec: estDuration,
        hasVoice: Boolean(wordsJson && fs.existsSync(path.join(dir, "audio", "mix.wav"))),
        hasStills,
        hasOutMp4: status.hasOutMp4,
        resumable: status.resumable,
        completedChunks: status.completedChunks,
        totalChunks: status.totalChunks,
        thumbnailUrl: hasThumb
          ? `/api/projects/${encodeURIComponent(entry.name)}/media/stills/shot-${encodeURIComponent(firstShotId)}.png?t=${Math.floor(getFileMtimeMs(thumbPath))}`
          : null,
        skillVersionWarning: status.skillVersionWarning,
        activeJob: active ? this.refreshActiveSnapshot(active) : null,
      });
    }

    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  private refreshActiveSnapshot(snap: ActiveJobSnapshot): ActiveJobSnapshot {
    const startedMs = Date.parse(snap.startedAt);
    const elapsedSec = Number(Math.max(0, (Date.now() - startedMs) / 1000).toFixed(1));
    let etaSec: number | null = snap.etaSec;
    if (snap.totalFrames > 0 && snap.completedFrames > 0 && snap.fpsEstimate && snap.fpsEstimate > 0) {
      etaSec = Number(Math.max(0, (snap.totalFrames - snap.completedFrames) / snap.fpsEstimate).toFixed(1));
    }
    return { ...snap, elapsedSec, etaSec };
  }

  private getExistingSlugs(): string[] {
    if (!fs.existsSync(this.projectsRoot)) return [];
    return fs
      .readdirSync(this.projectsRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  }

  createProject(input: { sourceMd: string; title?: string | undefined }): ReturnType<StudioService["getProjectDetail"]> {
    const rawMd = input.sourceMd.trim();
    if (!rawMd) {
      throw new BadRequestError("Nội dung file video.md không được để trống.");
    }

    const skills = this.loadAllSkills();
    const channels = this.loadAllChannels();
    const existingSlugs = this.getExistingSlugs();
    const parsed = parseVideoMarkdown(rawMd, { skills, channels, existingSlugs });

    const fallbackTitle = input.title?.trim() || "Video Méo Cam mới";
    const slug = parsed.bundle ? parsed.bundle.project.slug : toSafeSlug(fallbackTitle, existingSlugs);
    const projectDir = resolveConfinedProjectDir(this.projectsRoot, slug);
    if (!projectDir) {
      throw new BadRequestError(`Slug không hợp lệ: ${slug}`);
    }

    fs.mkdirSync(projectDir, { recursive: true });
    if (parsed.ok && parsed.bundle) {
      materializeProjectFiles(projectDir, input.sourceMd, parsed.bundle);
      updateJobState(projectDir, "parsed", null);
    } else {
      writeFileAtomic(path.join(projectDir, "source.md"), input.sourceMd);
      writeJsonAtomic(path.join(projectDir, "project.json"), {
        schemaVersion: 1,
        slug,
        title: fallbackTitle,
        channelId: "meo-cam",
        skillId: "cartoon-3d",
        skillVersion: "1.0.0",
        fps: 30,
        size: { width: 1080, height: 1920 },
        voices: {
          meo: "PLACEHOLDER_OWNER_LOCAL_VOICE",
          ban: "PLACEHOLDER_OWNER_LOCAL_VOICE",
          narrator: "PLACEHOLDER_OWNER_LOCAL_VOICE",
        },
        seed: 1,
      });
      updateJobState(projectDir, "draft", null);
    }

    return this.getProjectDetail(slug);
  }

  createProjectFromExample(skillId = "cartoon-3d"): ReturnType<StudioService["getProjectDetail"]> {
    const skills = this.loadAllSkills();
    const skill = skills[skillId];
    if (!skill || !skill.enabled) {
      throw new NotFoundError(`Skill '${skillId}' not found or disabled`);
    }
    const multiCharPath = path.join(skill.dir, "examples", "meo-va-ban-30s.md");
    const exampleContent = fs.existsSync(multiCharPath)
      ? fs.readFileSync(multiCharPath, "utf8")
      : skill.exampleContent;
    if (!exampleContent) {
      throw new NotFoundError(`Skill '${skillId}' has no runnable example file.`);
    }
    return this.createProject({ sourceMd: exampleContent });
  }

  duplicateProject(slug: string): ReturnType<StudioService["getProjectDetail"]> {
    const sourceDir = resolveConfinedProjectDir(this.projectsRoot, slug);
    if (!sourceDir || !fs.existsSync(sourceDir)) {
      throw new NotFoundError(`Không tìm thấy dự án '${slug}'.`);
    }
    const sourceMdPath = path.join(sourceDir, "source.md");
    if (!fs.existsSync(sourceMdPath)) {
      throw new NotFoundError(`Dự án '${slug}' thiếu file source.md.`);
    }
    const rawMd = fs.readFileSync(sourceMdPath, "utf8");
    return this.createProject({ sourceMd: rawMd });
  }

  deleteProject(slug: string): { ok: true; slug: string } {
    const projectDir = resolveConfinedProjectDir(this.projectsRoot, slug);
    if (!projectDir || !fs.existsSync(projectDir)) {
      throw new NotFoundError(`Không tìm thấy dự án '${slug}'.`);
    }
    if (this.activeJobs.has(slug)) {
      throw new ConflictError("Không thể xóa dự án khi tác vụ đang chạy. Hãy bấm Hủy trước.", 0);
    }
    fs.rmSync(projectDir, { recursive: true, force: true });
    return { ok: true, slug };
  }

  saveProjectScript(
    slug: string,
    input: { sourceMd: string; expectedVersion?: number | undefined },
  ): ReturnType<StudioService["getProjectDetail"]> {
    const projectDir = resolveConfinedProjectDir(this.projectsRoot, slug);
    if (!projectDir || !fs.existsSync(projectDir)) {
      throw new NotFoundError(`Không tìm thấy dự án '${slug}'.`);
    }
    if (this.activeJobs.has(slug)) {
      throw new ConflictError("Dự án đang xử lý, không thể ghi đè kịch bản lúc này.", 0);
    }

    const currentJob = readJsonIfExists<JobJson>(path.join(projectDir, "job.json"));
    const currentVersion = currentJob?.version ?? 0;
    if (
      typeof input.expectedVersion === "number" &&
      input.expectedVersion > 0 &&
      currentVersion > 0 &&
      input.expectedVersion !== currentVersion
    ) {
      throw new ConflictError(
        `Kịch bản đã được lưu ở tab khác (phiên bản hiện tại ${currentVersion}, bạn đang ở ${input.expectedVersion}). Hãy tải lại trước khi lưu.`,
        currentVersion,
      );
    }

    const skills = this.loadAllSkills();
    const channels = this.loadAllChannels();
    const parsed = parseVideoMarkdown(input.sourceMd, { skills, channels });

    if (parsed.ok && parsed.bundle) {
      // Preserve existing directory slug so URL & media caches remain attached to this project
      const bundleWithStableSlug = {
        ...parsed.bundle,
        project: {
          ...parsed.bundle.project,
          slug,
        },
      };
      materializeProjectFiles(projectDir, input.sourceMd, bundleWithStableSlug);
      const nextState = currentJob?.state === "done" || currentJob?.state === "review_stills"
        ? "review_script"
        : "parsed";
      updateJobState(projectDir, nextState, null);
    } else {
      writeFileAtomic(path.join(projectDir, "source.md"), input.sourceMd);
      updateJobState(projectDir, "draft", null);
    }

    return this.getProjectDetail(slug);
  }

  private getStillApprovalsPath(projectDir: string): string {
    return path.join(projectDir, "stills", "approvals.json");
  }

  saveStillApproval(
    slug: string,
    shotId: string,
    status: "pending" | "approved" | "flagged",
    note?: string,
  ) {
    const projectDir = resolveConfinedProjectDir(this.projectsRoot, slug);
    if (!projectDir || !fs.existsSync(projectDir)) {
      throw new NotFoundError(`Không tìm thấy dự án '${slug}'.`);
    }
    fs.mkdirSync(path.join(projectDir, "stills"), { recursive: true });
    const filePath = this.getStillApprovalsPath(projectDir);
    const data = readJsonIfExists<StillApprovalsFile>(filePath) ?? { version: 1, shots: {} };
    data.shots[shotId] = {
      shotId,
      status,
      note: note?.trim() || undefined,
      updatedAt: new Date().toISOString(),
    };
    writeJsonAtomic(filePath, data);
    return this.getProjectDetail(slug);
  }

  approveAllStills(slug: string) {
    const projectDir = resolveConfinedProjectDir(this.projectsRoot, slug);
    if (!projectDir || !fs.existsSync(projectDir)) {
      throw new NotFoundError(`Không tìm thấy dự án '${slug}'.`);
    }
    const shotsJson = readJsonIfExists<ShotsJson>(path.join(projectDir, "shots.json"));
    fs.mkdirSync(path.join(projectDir, "stills"), { recursive: true });
    const filePath = this.getStillApprovalsPath(projectDir);
    const data = readJsonIfExists<StillApprovalsFile>(filePath) ?? { version: 1, shots: {} };
    const now = new Date().toISOString();
    for (const shot of shotsJson?.shots ?? []) {
      data.shots[shot.id] = {
        shotId: shot.id,
        status: "approved",
        updatedAt: now,
      };
    }
    writeJsonAtomic(filePath, data);
    return this.getProjectDetail(slug);
  }

  getProjectDetail(slug: string) {
    const projectDir = resolveConfinedProjectDir(this.projectsRoot, slug);
    if (!projectDir || !fs.existsSync(projectDir)) {
      throw new NotFoundError(`Không tìm thấy dự án '${slug}'.`);
    }

    const installedSkills = this.loadAllSkills();
    const channels = this.loadAllChannels();
    const status: ProjectStatusReport = inspectProjectJob(projectDir, {
      recover: false,
      installedSkills,
    });

    const sourceMdPath = path.join(projectDir, "source.md");
    const sourceMd = fs.existsSync(sourceMdPath) ? fs.readFileSync(sourceMdPath, "utf8") : "";
    const validation = this.validateDraft(sourceMd);

    const projectJson = readJsonIfExists<ProjectJson>(path.join(projectDir, "project.json"));
    const scriptJson = readJsonIfExists<ScriptJson>(path.join(projectDir, "script.json"));
    const sayJson = readJsonIfExists<SayJson>(path.join(projectDir, "say.json"));
    const shotsJson = readJsonIfExists<ShotsJson>(path.join(projectDir, "shots.json"));
    const wordsJson = readJsonIfExists<WordsJson>(path.join(projectDir, "audio", "words.json"));
    const jobJson = readJsonIfExists<JobJson>(path.join(projectDir, "job.json"));
    const qaReport = readJsonIfExists<RenderVideoResult>(path.join(projectDir, "render", "qa-report.json"));
    const stillApprovals = readJsonIfExists<StillApprovalsFile>(this.getStillApprovalsPath(projectDir));

    const sourceMtime = getFileMtimeMs(sourceMdPath);
    const wordsMtime = getFileMtimeMs(path.join(projectDir, "audio", "words.json"));
    const mp4Mtime = getFileMtimeMs(path.join(projectDir, "out.mp4"));
    const outdatedSteps: string[] = [];
    if (wordsMtime > 0 && sourceMtime > wordsMtime + 500) {
      outdatedSteps.push("Giọng đọc & căn từ");
    }
    const stillsList = (shotsJson?.shots ?? []).map((shot) => {
      const filePath = path.join(projectDir, "stills", `shot-${shot.id}.png`);
      const exists = fs.existsSync(filePath);
      const mtime = exists ? Math.floor(getFileMtimeMs(filePath)) : 0;
      const approval = stillApprovals?.shots[shot.id];
      return {
        shotId: shot.id,
        title: shot.title,
        scene: shot.scene,
        camera: shot.camera,
        actors: shot.actors,
        exists,
        url: exists
          ? `/api/projects/${encodeURIComponent(slug)}/media/stills/shot-${encodeURIComponent(shot.id)}.png?t=${mtime}`
          : null,
        status: approval?.status ?? "pending",
        note: approval?.note ?? "",
      };
    });
    const anyStillExists = stillsList.some((s) => s.exists);
    const firstStillMtime = anyStillExists
      ? Math.max(...stillsList.map((s) => getFileMtimeMs(path.join(projectDir, "stills", `shot-${s.shotId}.png`))))
      : 0;
    if (firstStillMtime > 0 && sourceMtime > firstStillMtime + 500) {
      outdatedSteps.push("Duyệt hình");
    }
    if (mp4Mtime > 0 && sourceMtime > mp4Mtime + 500) {
      outdatedSteps.push("Xuất video MP4");
    }

    const lineAudioUrls: Record<string, string> = {};
    for (const line of wordsJson?.lines ?? []) {
      const abs = resolveConfinedSubpath(path.join(projectDir, "audio"), line.wavFile);
      if (abs && fs.existsSync(abs)) {
        const mtime = Math.floor(getFileMtimeMs(abs));
        lineAudioUrls[line.lineId] =
          `/api/projects/${encodeURIComponent(slug)}/media/audio/${line.wavFile.replace(/\\/g, "/")}?t=${mtime}`;
      }
    }

    const voWavPath = path.join(projectDir, "audio", "vo.wav");
    const mixWavPath = path.join(projectDir, "audio", "mix.wav");
    const outMp4Path = path.join(projectDir, "out.mp4");

    const skill = installedSkills[projectJson?.skillId ?? "cartoon-3d"];
    const channel = channels[projectJson?.channelId ?? "meo-cam"];
    const active = this.activeJobs.get(slug)?.snapshot ?? null;

    return {
      slug,
      projectDir,
      sourceMd,
      project: projectJson,
      script: scriptJson,
      say: sayJson,
      shots: shotsJson,
      words: wordsJson,
      job: jobJson,
      status,
      validation: {
        ok: validation.result.ok,
        errors: validation.result.errors,
        warnings: validation.result.warnings,
        stats: validation.result.stats,
        copyErrorsText: validation.copyErrorsText,
      },
      catalog: skill?.enabled ? skill.catalog : null,
      palette: channel?.palette ?? null,
      channelVoices: channel?.config.voices ?? {},
      outdatedSteps,
      stills: stillsList,
      lineAudioUrls,
      voWavUrl: fs.existsSync(voWavPath)
        ? `/api/projects/${encodeURIComponent(slug)}/media/audio/vo.wav?t=${Math.floor(getFileMtimeMs(voWavPath))}`
        : null,
      mixWavUrl: fs.existsSync(mixWavPath)
        ? `/api/projects/${encodeURIComponent(slug)}/media/audio/mix.wav?t=${Math.floor(getFileMtimeMs(mixWavPath))}`
        : null,
      outMp4Url: fs.existsSync(outMp4Path)
        ? `/api/projects/${encodeURIComponent(slug)}/media/out.mp4?t=${Math.floor(getFileMtimeMs(outMp4Path))}`
        : null,
      outMp4Path: fs.existsSync(outMp4Path) ? outMp4Path : null,
      qaReport,
      logs: active ? active.logs : readLatestLogTail(projectDir),
      activeJob: active ? this.refreshActiveSnapshot(active) : null,
    };
  }

  subscribeEvents(slug: string, listener: (ev: StudioSseEvent) => void): () => void {
    const channel = `job:${slug}`;
    this.events.on(channel, listener);
    return () => {
      this.events.off(channel, listener);
    };
  }

  private emitEvent(slug: string, type: StudioSseEvent["type"], data: unknown): void {
    this.events.emit(`job:${slug}`, {
      type,
      timestamp: new Date().toISOString(),
      data,
    } satisfies StudioSseEvent);
  }

  private getProviders(fakeAudio: boolean): { ttsProvider?: TtsProvider; alignProvider?: AlignProvider } {
    if (this.ttsProviderFactory) {
      return this.ttsProviderFactory(fakeAudio);
    }
    if (fakeAudio) {
      return createSyntheticAudioProviders();
    }
    return {};
  }

  private createRenderEngine(projectDir: string): RenderEngine {
    if (this.renderEngineFactory) {
      return this.renderEngineFactory();
    }
    const projectJson = readJsonIfExists<ProjectJson>(path.join(projectDir, "project.json"));
    const skillId = projectJson?.skillId ?? "cartoon-3d";
    const skill = this.loadAllSkills()[skillId];
    const skillEngine = skill?.enabled ? skill.manifest.engine : "playwright";
    return createRenderEngineForSkill(skillEngine);
  }

  startJob(
    slug: string,
    kind: "voice" | "stills" | "render",
    opts: {
      regenerateLines?: string[] | undefined;
      voiceOverride?: string | undefined;
      chunkSize?: number | undefined;
      resume?: boolean | undefined;
      fakeAudio?: boolean | undefined;
    } = {},
  ): ActiveJobSnapshot {
    const projectDir = resolveConfinedProjectDir(this.projectsRoot, slug);
    if (!projectDir || !fs.existsSync(projectDir)) {
      throw new NotFoundError(`Không tìm thấy dự án '${slug}'.`);
    }
    if (this.activeJobs.has(slug)) {
      throw new ConflictError("Dự án này đang có tác vụ chạy. Hãy chờ hoàn tất hoặc bấm Hủy.", 0);
    }

    const sourceMarkdownPath = path.join(projectDir, "source.md");
    if (!fs.existsSync(sourceMarkdownPath)) {
      throw new BadRequestError("Dự án thiếu file source.md.");
    }

    const settings = this.getSettings();
    const useFakeAudio = opts.fakeAudio ?? settings.useFakeAudio;
    const chunkSize = opts.chunkSize ?? settings.chunkSize;
    const controller = new AbortController();
    const startedAtMs = Date.now();

    const snapshot: ActiveJobSnapshot = {
      slug,
      kind,
      running: true,
      phase: kind === "voice" ? "voicing" : kind === "stills" ? "stills" : "preparing",
      completedFrames: 0,
      totalFrames: 0,
      chunkIndex: 0,
      totalChunks: 0,
      fpsEstimate: null,
      startedAt: new Date(startedAtMs).toISOString(),
      elapsedSec: 0,
      etaSec: null,
      logs: [],
    };

    const runtime: ActiveJobRuntime = {
      slug,
      kind,
      controller,
      startedAtMs,
      snapshot,
    };
    this.activeJobs.set(slug, runtime);

    const pushLog = (message: string) => {
      snapshot.logs.push(message);
      if (snapshot.logs.length > 300) {
        snapshot.logs.splice(0, snapshot.logs.length - 300);
      }
      snapshot.elapsedSec = Number(((Date.now() - startedAtMs) / 1000).toFixed(1));
      this.emitEvent(slug, "log", { message, elapsedSec: snapshot.elapsedSec });
    };

    const onProgress = (p: RenderProgress) => {
      snapshot.phase = p.phase;
      snapshot.completedFrames = p.completedFrames;
      snapshot.totalFrames = p.totalFrames;
      snapshot.chunkIndex = p.chunkIndex;
      snapshot.totalChunks = p.totalChunks;
      snapshot.fpsEstimate = p.fpsEstimate ?? snapshot.fpsEstimate;
      const updated = this.refreshActiveSnapshot(snapshot);
      snapshot.elapsedSec = updated.elapsedSec;
      snapshot.etaSec = updated.etaSec;
      this.emitEvent(slug, "progress", updated);
    };

    const providers = this.getProviders(useFakeAudio);
    const voiceOverride = opts.voiceOverride?.trim() || settings.defaultVoice.trim() || undefined;

    void (async () => {
      try {
        this.emitEvent(slug, "state", this.refreshActiveSnapshot(snapshot));

        if (kind === "voice") {
          const lock = acquireProjectLock(projectDir, "studio:ui:voice");
          try {
            const res = await runAudioPipeline({
              workspaceRoot: this.workspaceRoot,
              sourceMarkdownPath,
              projectDir,
              voiceOverride,
              regenerateLines: opts.regenerateLines,
              ttsProvider: providers.ttsProvider,
              alignProvider: providers.alignProvider,
              signal: controller.signal,
              onLog: pushLog,
            });
            snapshot.running = false;
            snapshot.phase = "done";
            this.emitEvent(slug, "done", {
              kind,
              synthesizedLines: res.synthesizedLines.length,
              cachedLines: res.cachedLines.length,
              totalDurationSec: res.wordsJson.totalDurationSec,
            });
          } finally {
            lock.release();
          }
        } else {
          const engine = this.createRenderEngine(projectDir);
          const res = await runProjectBuild({
            workspaceRoot: this.workspaceRoot,
            sourceMarkdownPath,
            projectDir,
            voiceOverride,
            chunkSize,
            resume: opts.resume ?? true,
            stillsOnly: kind === "stills",
            skipStills: false,
            commandName: `studio:ui:${kind}`,
            ttsProvider: providers.ttsProvider,
            alignProvider: providers.alignProvider,
            renderEngine: engine,
            signal: controller.signal,
            onLog: pushLog,
            onProgress,
          });
          snapshot.running = false;
          if (res.cancelled) {
            snapshot.phase = "cancelled";
            this.emitEvent(slug, "cancelled", { kind });
          } else {
            snapshot.phase = res.ok ? "done" : "failed";
            this.emitEvent(slug, "done", {
              kind,
              ok: res.ok,
              resumed: res.resumed,
              outMp4Path: res.render?.outMp4Path ?? null,
            });
          }
        }
      } catch (err) {
        snapshot.running = false;
        if (err instanceof PipelineCancelledError || err instanceof RenderCancelledError) {
          snapshot.phase = "cancelled";
          this.emitEvent(slug, "cancelled", { kind });
        } else {
          const message = err instanceof Error ? err.message : String(err);
          snapshot.phase = "failed";
          pushLog(`[error] ${message}`);
          this.emitEvent(slug, "error", { kind, message });
        }
      } finally {
        this.activeJobs.delete(slug);
      }
    })();

    return this.refreshActiveSnapshot(snapshot);
  }

  cancelJob(slug: string): { ok: boolean; message: string } {
    const active = this.activeJobs.get(slug);
    if (!active) {
      return { ok: false, message: "Không có tác vụ nào đang chạy cho dự án này." };
    }
    active.controller.abort();
    return { ok: true, message: "Đã gửi yêu cầu hủy gọn. Đang lưu tiến trình và đóng tác vụ..." };
  }

  async runSystemCheck(): Promise<DoctorReport> {
    return runDoctor(this.workspaceRoot);
  }

  openProjectFolder(slug: string): { ok: boolean; path: string; openedInOs: boolean } {
    const projectDir = resolveConfinedProjectDir(this.projectsRoot, slug);
    if (!projectDir || !fs.existsSync(projectDir)) {
      throw new NotFoundError(`Không tìm thấy dự án '${slug}'.`);
    }
    let openedInOs = false;
    if (process.platform === "win32") {
      try {
        execFile("explorer.exe", [projectDir], () => undefined);
        openedInOs = true;
      } catch {
        openedInOs = false;
      }
    }
    return { ok: true, path: projectDir, openedInOs };
  }
}
