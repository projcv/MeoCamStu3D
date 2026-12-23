import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { LoadedSkill } from "@meocam/parser";
import type { JobJson, JobState, ParsedProjectBundle, ProjectJson, WordsJson } from "@meocam/schema";
import { readJsonIfExists, writeJsonAtomic } from "./atomic-fs.ts";
import { updateJobState } from "./audio-pipeline.ts";
import type { TtsCacheManifest } from "./tts-cache.ts";

export const PROJECT_LOCK_FILE = ".lock.json";

export const RUNNING_JOB_STATES: ReadonlySet<JobState> = new Set<JobState>([
  "voicing",
  "aligning",
  "rendering",
]);

export interface ProjectLockInfo {
  pid: number;
  startedAt: string;
  command: string;
  hostname: string;
}

export class ProjectLockedError extends Error {
  readonly pid: number;
  readonly lockPath: string;
  readonly startedAt: string;

  constructor(info: ProjectLockInfo, lockPath: string) {
    super(
      `Project is locked by active process PID ${info.pid} (started ${info.startedAt}, command: ${info.command})`,
    );
    this.name = "ProjectLockedError";
    this.pid = info.pid;
    this.lockPath = lockPath;
    this.startedAt = info.startedAt;
  }
}

export class PipelineCancelledError extends Error {
  constructor(message = "Pipeline cancelled via AbortSignal") {
    super(message);
    this.name = "PipelineCancelledError";
  }
}

/**
 * Checks whether an OS process with the given PID is currently alive.
 */
export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return code === "EPERM";
  }
}

export interface ProjectLockHandle {
  lockPath: string;
  previousState: JobState | null;
  recoveredFromInterrupted: boolean;
  staleLockCleared: boolean;
  release: () => void;
}

/**
 * Acquires an exclusive lock on a project directory (Section 12).
 * - Rejects concurrent runs if another live PID holds the lock.
 * - Automatically clears stale locks from dead/killed processes and marks any
 *   stale running job.json state (voicing/aligning/rendering) as 'interrupted'.
 */
export function acquireProjectLock(
  projectDir: string,
  command = "studio:build",
): ProjectLockHandle {
  fs.mkdirSync(projectDir, { recursive: true });
  const lockPath = path.join(projectDir, PROJECT_LOCK_FILE);
  let staleLockCleared = false;

  const existing = readJsonIfExists<ProjectLockInfo>(lockPath);
  if (existing && typeof existing.pid === "number") {
    if (existing.pid !== process.pid && isProcessAlive(existing.pid)) {
      throw new ProjectLockedError(existing, lockPath);
    }
    try {
      fs.unlinkSync(lockPath);
      staleLockCleared = true;
    } catch {
      // Ignore race if lock was just removed
    }
  }

  const jobPath = path.join(projectDir, "job.json");
  const prevJob = readJsonIfExists<JobJson>(jobPath);
  const previousState: JobState | null = prevJob?.state ?? null;
  let recoveredFromInterrupted = false;

  if (prevJob && RUNNING_JOB_STATES.has(prevJob.state)) {
    updateJobState(projectDir, "interrupted", {
      step: prevJob.state,
      message: `Previous run stopped unexpectedly during '${prevJob.state}'.`,
      hint: "Resuming from cached audio and completed render chunks.",
    });
    recoveredFromInterrupted = true;
  }

  const lockInfo: ProjectLockInfo = {
    pid: process.pid,
    startedAt: new Date().toISOString(),
    command,
    hostname: os.hostname(),
  };
  writeJsonAtomic(lockPath, lockInfo);

  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    try {
      const current = readJsonIfExists<ProjectLockInfo>(lockPath);
      if (current && current.pid === process.pid) {
        fs.unlinkSync(lockPath);
      }
    } catch {
      // Best-effort cleanup
    }
  };

  return {
    lockPath,
    previousState: recoveredFromInterrupted ? "interrupted" : previousState,
    recoveredFromInterrupted,
    staleLockCleared,
    release,
  };
}

interface ChunkManifestLite {
  totalFrames?: number;
  chunkSize?: number;
  completedChunks?: number[];
}

export interface ProjectStatusReport {
  projectDir: string;
  slug: string | null;
  title: string | null;
  skillId: string | null;
  skillVersion: string | null;
  state: JobState | "unknown";
  jobVersion: number;
  updatedAt: string | null;
  error: { step: string; message: string; hint: string } | null;
  lockActive: boolean;
  lockPid: number | null;
  staleLockCleared: boolean;
  recoveredToInterrupted: boolean;
  resumable: boolean;
  cachedAudioLines: number;
  totalAudioLines: number;
  completedChunks: number;
  totalChunks: number;
  hasOutMp4: boolean;
  skillVersionWarning: string | null;
}

/**
 * Inspects a project directory and optionally recovers stale locks / crashed jobs (Section 12).
 */
export function inspectProjectJob(
  projectDir: string,
  opts: {
    recover?: boolean | undefined;
    installedSkills?: Record<string, LoadedSkill> | undefined;
  } = {},
): ProjectStatusReport {
  const recover = opts.recover ?? true;
  const lockPath = path.join(projectDir, PROJECT_LOCK_FILE);
  const jobPath = path.join(projectDir, "job.json");
  const projectPath = path.join(projectDir, "project.json");
  const ttsCachePath = path.join(projectDir, "audio", "tts-cache.json");
  const wordsPath = path.join(projectDir, "audio", "words.json");
  const chunksPath = path.join(projectDir, "render", "chunks.json");
  const outMp4Path = path.join(projectDir, "out.mp4");

  const lock = readJsonIfExists<ProjectLockInfo>(lockPath);
  const lockPid = lock && typeof lock.pid === "number" ? lock.pid : null;
  const lockActive = lockPid !== null && isProcessAlive(lockPid);
  let staleLockCleared = false;

  if (lock && !lockActive && recover) {
    try {
      fs.unlinkSync(lockPath);
      staleLockCleared = true;
    } catch {
      // Ignore cleanup race
    }
  }

  let job = readJsonIfExists<JobJson>(jobPath);
  let recoveredToInterrupted = false;
  if (job && RUNNING_JOB_STATES.has(job.state) && !lockActive && recover) {
    job = updateJobState(projectDir, "interrupted", {
      step: job.state,
      message: `Previous run stopped unexpectedly during '${job.state}'.`,
      hint: "Re-run 'pnpm studio:build' on this project to resume from cache.",
    });
    recoveredToInterrupted = true;
  }

  const projectJson = readJsonIfExists<ProjectJson>(projectPath);
  const ttsCache = readJsonIfExists<TtsCacheManifest>(ttsCachePath);
  const wordsJson = readJsonIfExists<WordsJson>(wordsPath);
  const chunks = readJsonIfExists<ChunkManifestLite>(chunksPath);

  const cachedAudioLines = ttsCache
    ? Object.values(ttsCache.lines).filter((entry) =>
        entry.takes.some((t) => t.take === entry.activeTake && !t.cacheKey.startsWith("failed-")),
      ).length
    : 0;
  const totalAudioLines = wordsJson?.lines.length ?? cachedAudioLines;

  const completedChunks = Array.isArray(chunks?.completedChunks) ? chunks.completedChunks.length : 0;
  const totalChunks =
    chunks && typeof chunks.totalFrames === "number" && typeof chunks.chunkSize === "number" && chunks.chunkSize > 0
      ? Math.ceil(chunks.totalFrames / chunks.chunkSize)
      : 0;

  let skillVersionWarning: string | null = null;
  if (projectJson && opts.installedSkills) {
    const installed = opts.installedSkills[projectJson.skillId];
    if (installed && installed.enabled && installed.manifest.version !== projectJson.skillVersion) {
      skillVersionWarning = `Project targets ${projectJson.skillId}@${projectJson.skillVersion}, but installed skill is ${installed.manifest.version} (not rewritten automatically).`;
    }
  }

  const state: JobState | "unknown" = job?.state ?? "unknown";
  const resumable =
    !lockActive &&
    (state === "interrupted" ||
      state === "cancelled" ||
      state === "failed" ||
      state === "review_stills" ||
      state === "parsed") &&
    (cachedAudioLines > 0 || completedChunks > 0);

  return {
    projectDir,
    slug: projectJson?.slug ?? null,
    title: projectJson?.title ?? null,
    skillId: projectJson?.skillId ?? null,
    skillVersion: projectJson?.skillVersion ?? null,
    state,
    jobVersion: job?.version ?? 0,
    updatedAt: job?.updatedAt ?? null,
    error: job?.error ?? null,
    lockActive,
    lockPid,
    staleLockCleared,
    recoveredToInterrupted,
    resumable,
    cachedAudioLines,
    totalAudioLines,
    completedChunks,
    totalChunks,
    hasOutMp4: fs.existsSync(outMp4Path),
    skillVersionWarning,
  };
}

/**
 * Scans all project directories under `projectsRoot` on startup, marking stale
 * running jobs as 'interrupted' (Section 12).
 */
export function recoverInterruptedProjects(
  projectsRoot: string,
  opts: { installedSkills?: Record<string, LoadedSkill> | undefined } = {},
): ProjectStatusReport[] {
  if (!fs.existsSync(projectsRoot)) {
    return [];
  }
  const reports: ProjectStatusReport[] = [];
  const entries = fs.readdirSync(projectsRoot, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(projectsRoot, entry.name);
    if (
      !fs.existsSync(path.join(dir, "job.json")) &&
      !fs.existsSync(path.join(dir, "project.json"))
    ) {
      continue;
    }
    reports.push(
      inspectProjectJob(dir, {
        recover: true,
        installedSkills: opts.installedSkills,
      }),
    );
  }
  return reports.sort((a, b) => a.projectDir.localeCompare(b.projectDir));
}

export interface ProjectLogger {
  logFilePath: string;
  log: (message: string) => void;
}

/**
 * Creates a crash-safe append-only file logger under `projects/<slug>/logs/` (Section 8).
 */
export function createProjectLogger(
  projectDir: string,
  opts: {
    prefix?: string | undefined;
    onLog?: ((message: string) => void) | undefined;
  } = {},
): ProjectLogger {
  const logsDir = path.join(projectDir, "logs");
  fs.mkdirSync(logsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const prefix = opts.prefix ?? "run";
  const logFilePath = path.join(logsDir, `${prefix}-${stamp}-${process.pid}.log`);

  const log = (message: string) => {
    const line = `[${new Date().toISOString()}] ${message}\n`;
    try {
      fs.appendFileSync(logFilePath, line, "utf8");
    } catch {
      // Never crash a build due to logging I/O error
    }
    opts.onLog?.(message);
  };

  return { logFilePath, log };
}

export interface JobPreflightOptions {
  projectDir: string;
  bundle: ParsedProjectBundle;
  installedSkills: Record<string, LoadedSkill>;
  minDiskWarnMb?: number | undefined;
  minDiskErrorMb?: number | undefined;
  minRamWarnMb?: number | undefined;
}

export interface JobPreflightResult {
  ok: boolean;
  freeDiskMb: number | null;
  freeRamMb: number;
  warnings: string[];
  errors: string[];
}

function findNearestExistingDir(targetPath: string): string {
  let current = path.resolve(targetPath);
  while (!fs.existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return current;
}

/**
 * Runs disk space, RAM, and skillVersion preflight checks before a job starts (Section 12).
 * Never silently rewrites skillVersion; surfaces a clear warning instead.
 */
export function runJobPreflight(opts: JobPreflightOptions): JobPreflightResult {
  const minDiskWarnMb = opts.minDiskWarnMb ?? 1024;
  const minDiskErrorMb = opts.minDiskErrorMb ?? 200;
  const minRamWarnMb = opts.minRamWarnMb ?? 512;

  const warnings: string[] = [];
  const errors: string[] = [];

  let freeDiskMb: number | null = null;
  try {
    const probeDir = findNearestExistingDir(opts.projectDir);
    const stat = fs.statfsSync(probeDir);
    const freeBytes = Number(stat.bavail) * Number(stat.bsize);
    if (Number.isFinite(freeBytes) && freeBytes >= 0) {
      freeDiskMb = Math.floor(freeBytes / (1024 * 1024));
      if (freeDiskMb < minDiskErrorMb) {
        errors.push(
          `Insufficient free disk space on ${probeDir}: ${freeDiskMb} MB available (minimum required: ${minDiskErrorMb} MB).`,
        );
      } else if (freeDiskMb < minDiskWarnMb) {
        warnings.push(
          `Low free disk space on ${probeDir}: ${freeDiskMb} MB available (recommended >= ${minDiskWarnMb} MB).`,
        );
      }
    }
  } catch {
    // statfsSync unavailable on some virtual filesystems; treat as unknown without blocking
  }

  const freeRamMb = Math.floor(os.freemem() / (1024 * 1024));
  if (freeRamMb < minRamWarnMb) {
    warnings.push(
      `Low free RAM: ${freeRamMb} MB available (recommended >= ${minRamWarnMb} MB for TTS/ASR + WebGL).`,
    );
  }

  // Section 12: compare skillVersion against installed skill and existing project.json; warn, never rewrite silently
  const installed = opts.installedSkills[opts.bundle.project.skillId];
  if (installed && installed.enabled && installed.manifest.version !== opts.bundle.project.skillVersion) {
    warnings.push(
      `Script targets skillVersion '${opts.bundle.project.skillVersion}', but installed '${installed.id}' is '${installed.manifest.version}' (kept as-is, not rewritten).`,
    );
  }

  const existingProject = readJsonIfExists<ProjectJson>(path.join(opts.projectDir, "project.json"));
  if (
    existingProject &&
    existingProject.skillId === opts.bundle.project.skillId &&
    existingProject.skillVersion !== opts.bundle.project.skillVersion
  ) {
    warnings.push(
      `Existing project.json used skillVersion '${existingProject.skillVersion}', incoming script specifies '${opts.bundle.project.skillVersion}'.`,
    );
  }

  return {
    ok: errors.length === 0,
    freeDiskMb,
    freeRamMb,
    warnings,
    errors,
  };
}
