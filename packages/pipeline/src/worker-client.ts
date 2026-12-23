import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import type { WavQualityMetrics } from "@meocam/schema";
import type { AsrWord } from "@meocam/timeline";
import type {
  AlignProvider,
  AlignTranscribeRequest,
  AlignTranscribeResult,
  PresetVoiceInfo,
  TtsProvider,
  TtsSynthesizeRequest,
  TtsSynthesizeResult,
} from "./providers.ts";

interface WorkerResponse {
  id: number | null;
  ok: boolean;
  result?: Record<string, unknown>;
  error?: { type: string; message: string };
}

interface PendingRequest {
  resolve: (value: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

export interface JsonLineWorkerOptions {
  name: string;
  command: string;
  args: string[];
  cwd: string;
  env?: Record<string, string>;
  defaultTimeoutMs?: number;
}

/**
 * Manages a long-lived Python JSON-line worker process (Section 10.1 & 10.2).
 * - Sets PYTHONUTF8=1 and keeps stdout strictly for JSON protocol.
 * - Attaches request IDs and timeouts.
 * - Restarts a dead worker ONCE, then fails the step if it dies again.
 */
export class JsonLineWorkerProcess {
  private readonly opts: JsonLineWorkerOptions;
  private proc: ChildProcessWithoutNullStreams | null = null;
  private rl: readline.Interface | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingRequest>();
  private stderrTail: string[] = [];
  private restartCount = 0;
  private disposed = false;

  constructor(opts: JsonLineWorkerOptions) {
    this.opts = opts;
  }

  private ensureStarted(): void {
    if (this.disposed) {
      throw new Error(`Worker '${this.opts.name}' has already been disposed`);
    }
    if (this.proc && !this.proc.killed && this.proc.exitCode === null) {
      return;
    }

    const child = spawn(this.opts.command, this.opts.args, {
      cwd: this.opts.cwd,
      env: {
        ...process.env,
        PYTHONUTF8: "1",
        PYTHONIOENCODING: "utf-8",
        HF_HUB_DISABLE_SYMLINKS_WARNING: "1",
        ...(this.opts.env ?? {}),
      },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });

    this.proc = child;
    this.stderrTail = [];

    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      for (const line of chunk.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed) {
          this.stderrTail.push(trimmed);
          if (this.stderrTail.length > 30) {
            this.stderrTail.shift();
          }
        }
      }
    });

    this.rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
    this.rl.on("line", (rawLine: string) => {
      const line = rawLine.trim();
      if (!line) return;

      let resp: WorkerResponse;
      try {
        resp = JSON.parse(line) as WorkerResponse;
      } catch {
        this.stderrTail.push(`[non-json stdout] ${line}`);
        return;
      }

      if (typeof resp.id !== "number") return;
      const entry = this.pending.get(resp.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      this.pending.delete(resp.id);

      if (resp.ok) {
        entry.resolve(resp.result ?? {});
      } else {
        const errType = resp.error?.type ?? "WorkerError";
        const errMsg = resp.error?.message ?? "Unknown worker error";
        entry.reject(new Error(`[${this.opts.name}] ${errType}: ${errMsg}`));
      }
    });

    const handleTermination = (reason: string) => {
      if (this.proc === child) {
        this.proc = null;
      }
      if (this.rl) {
        this.rl.close();
        this.rl = null;
      }
      const tail = this.stderrTail.slice(-6).join(" | ");
      const err = new Error(
        `Worker '${this.opts.name}' terminated unexpectedly (${reason})${tail ? `: ${tail}` : ""}`,
      );
      for (const [id, entry] of this.pending.entries()) {
        clearTimeout(entry.timer);
        this.pending.delete(id);
        entry.reject(err);
      }
    };

    child.once("error", (err) => handleTermination(`spawn error: ${err.message}`));
    child.once("exit", (code, signal) => handleTermination(`exit=${code ?? "null"} signal=${signal ?? "none"}`));
  }

  private sendOnce(
    payload: Record<string, unknown>,
    timeoutMs: number,
  ): Promise<Record<string, unknown>> {
    this.ensureStarted();
    const child = this.proc;
    if (!child || !child.stdin.writable) {
      return Promise.reject(new Error(`Worker '${this.opts.name}' stdin is not writable`));
    }

    const id = this.nextId++;
    const message = JSON.stringify({ id, ...payload }) + "\n";

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        // Kill hung worker so next call can restart cleanly
        try {
          child.kill();
        } catch {
          // ignore
        }
        const tail = this.stderrTail.slice(-4).join(" | ");
        reject(
          new Error(
            `Worker '${this.opts.name}' request #${id} timed out after ${timeoutMs}ms${tail ? `: ${tail}` : ""}`,
          ),
        );
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });
      child.stdin.write(message, "utf8", (writeErr) => {
        if (writeErr) {
          clearTimeout(timer);
          this.pending.delete(id);
          reject(new Error(`Failed writing to '${this.opts.name}': ${writeErr.message}`));
        }
      });
    });
  }

  /**
   * Sends a JSON-line request. If the worker dies unexpectedly, restarts it ONCE
   * and retries the request once; if it fails again, throws immediately.
   */
  async request(
    payload: Record<string, unknown>,
    timeoutMs?: number,
  ): Promise<Record<string, unknown>> {
    const effectiveTimeout = timeoutMs ?? this.opts.defaultTimeoutMs ?? 180_000;
    try {
      return await this.sendOnce(payload, effectiveTimeout);
    } catch (err) {
      const isWorkerDeath =
        err instanceof Error &&
        (err.message.includes("terminated unexpectedly") ||
          err.message.includes("stdin is not writable") ||
          err.message.includes("timed out"));

      if (isWorkerDeath && this.restartCount < 1 && !this.disposed) {
        this.restartCount += 1;
        this.proc = null;
        return await this.sendOnce(payload, effectiveTimeout);
      }
      throw err;
    }
  }

  getRestartCount(): number {
    return this.restartCount;
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;

    const child = this.proc;
    if (!child || child.exitCode !== null) {
      this.proc = null;
      return;
    }

    try {
      await Promise.race([
        this.sendOnce({ cmd: "shutdown" }, 3_000).catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, 3_000)),
      ]);
    } finally {
      if (child.exitCode === null) {
        try {
          child.kill();
        } catch {
          // ignore
        }
      }
      this.rl?.close();
      this.rl = null;
      this.proc = null;
    }
  }
}

export interface VieNeuTtsProviderOptions {
  workspaceRoot: string;
  mode?: string;
  timeoutMs?: number;
}

const PLACEHOLDER_VOICE_PREFIX = "PLACEHOLDER";

export class VieNeuTtsProvider implements TtsProvider {
  readonly name = "vieneu";
  readonly modelVersion: string;
  private readonly workspaceRoot: string;
  private readonly worker: JsonLineWorkerProcess;
  private readonly timeoutMs: number;
  private cachedVoices: PresetVoiceInfo[] | null = null;

  constructor(opts: VieNeuTtsProviderOptions) {
    const mode = opts.mode ?? process.env.VIENEU_MODE ?? "v3turbo";
    this.modelVersion = `vieneu-3.7.1-${mode}`;
    this.workspaceRoot = opts.workspaceRoot;
    this.timeoutMs = opts.timeoutMs ?? 240_000;
    this.worker = new JsonLineWorkerProcess({
      name: "tts-worker",
      command: "uv",
      args: ["run", "--python", "3.12", "python", "worker.py"],
      cwd: path.join(opts.workspaceRoot, "workers", "tts"),
      env: { VIENEU_MODE: mode },
      defaultTimeoutMs: this.timeoutMs,
    });
  }

  async listVoices(): Promise<PresetVoiceInfo[]> {
    if (this.cachedVoices) return this.cachedVoices;
    const res = await this.worker.request({ cmd: "list_voices" }, this.timeoutMs);
    const voices = Array.isArray(res.voices) ? (res.voices as PresetVoiceInfo[]) : [];
    this.cachedVoices = voices;
    return voices;
  }

  private resolveRefAudioPath(rawPath: string): string {
    if (path.isAbsolute(rawPath)) return rawPath;
    const fromRoot = path.resolve(this.workspaceRoot, rawPath);
    if (fs.existsSync(fromRoot)) return fromRoot;
    const fromVoices = path.resolve(this.workspaceRoot, "voices", rawPath);
    if (fs.existsSync(fromVoices)) return fromVoices;
    return fromRoot;
  }

  async synthesizeLine(req: TtsSynthesizeRequest): Promise<TtsSynthesizeResult> {
    let refAudio = req.refAudio ? this.resolveRefAudioPath(req.refAudio) : undefined;
    let voice = req.voice;

    if (!refAudio && voice && voice.startsWith("ref:")) {
      refAudio = this.resolveRefAudioPath(voice.slice(4).trim());
      voice = undefined;
    } else if (!refAudio && voice && voice.toLowerCase().endsWith(".wav")) {
      const candidate = this.resolveRefAudioPath(voice);
      if (fs.existsSync(candidate)) {
        refAudio = candidate;
        voice = undefined;
      }
    }

    // If channel still uses placeholder voice and owner hasn't passed --ref-audio/--voice,
    // gracefully fall back to the first VieNeu preset voice so M2 works out-of-the-box.
    if (!refAudio && (!voice || voice.startsWith(PLACEHOLDER_VOICE_PREFIX))) {
      const presets = await this.listVoices();
      voice = presets[0]?.id;
    }

    const res = await this.worker.request(
      {
        cmd: "synthesize",
        text: req.text,
        outputPath: req.outputPath,
        ...(voice ? { voice } : {}),
        ...(refAudio ? { refAudio } : {}),
        denoise: req.denoise ?? true,
      },
      this.timeoutMs,
    );

    return {
      outputPath: String(res.outputPath ?? req.outputPath),
      voice: String(res.voice ?? voice ?? "default"),
      elapsedSec: Number(res.elapsedSec ?? 0),
      metrics: res.metrics as WavQualityMetrics,
    };
  }

  async dispose(): Promise<void> {
    await this.worker.dispose();
  }
}

export interface FasterWhisperAlignProviderOptions {
  workspaceRoot: string;
  modelSize?: string;
  device?: string;
  computeType?: string;
  downloadRoot?: string;
  timeoutMs?: number;
}

export class FasterWhisperAlignProvider implements AlignProvider {
  readonly name = "faster-whisper";
  readonly modelVersion: string;
  private readonly worker: JsonLineWorkerProcess;
  private readonly timeoutMs: number;

  constructor(opts: FasterWhisperAlignProviderOptions) {
    const modelSize = opts.modelSize ?? process.env.WHISPER_MODEL ?? "medium";
    const device = opts.device ?? process.env.WHISPER_DEVICE ?? "cpu";
    const computeType = opts.computeType ?? process.env.WHISPER_COMPUTE_TYPE ?? "int8";
    const downloadRoot =
      opts.downloadRoot ??
      process.env.WHISPER_DOWNLOAD_ROOT ??
      path.join(opts.workspaceRoot, "models", "faster-whisper");

    this.modelVersion = `faster-whisper-1.2.1-${modelSize}-${computeType}`;
    this.timeoutMs = opts.timeoutMs ?? 300_000;
    this.worker = new JsonLineWorkerProcess({
      name: "asr-worker",
      command: "uv",
      args: ["run", "--python", "3.12", "python", "worker.py"],
      cwd: path.join(opts.workspaceRoot, "workers", "asr"),
      env: {
        WHISPER_MODEL: modelSize,
        WHISPER_DEVICE: device,
        WHISPER_COMPUTE_TYPE: computeType,
        WHISPER_DOWNLOAD_ROOT: downloadRoot,
      },
      defaultTimeoutMs: this.timeoutMs,
    });
  }

  async transcribeLine(req: AlignTranscribeRequest): Promise<AlignTranscribeResult> {
    const res = await this.worker.request(
      {
        cmd: "transcribe",
        audioPath: req.audioPath,
        language: req.language ?? "vi",
      },
      this.timeoutMs,
    );

    const rawWords = Array.isArray(res.words) ? (res.words as AsrWord[]) : [];
    return {
      audioPath: String(res.audioPath ?? req.audioPath),
      language: String(res.language ?? req.language ?? "vi"),
      durationSec: Number(res.durationSec ?? 0),
      words: rawWords,
      elapsedSec: Number(res.transcribeElapsedSec ?? 0),
    };
  }

  async dispose(): Promise<void> {
    await this.worker.dispose();
  }
}
