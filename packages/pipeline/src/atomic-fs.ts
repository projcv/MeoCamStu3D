import fs from "node:fs";
import path from "node:path";

const RETRYABLE_RENAME_CODES = new Set(["EPERM", "EBUSY", "EACCES"]);

function sleepSync(ms: number): void {
  const sab = new SharedArrayBuffer(4);
  const view = new Int32Array(sab);
  Atomics.wait(view, 0, 0, ms);
}

/**
 * Builds a sibling temp path that preserves the target file extension
 * (e.g. "vo.wav" -> "vo.12345.tmp.wav") so tools like FFmpeg/soundfile
 * infer the exact format from the extension.
 */
export function buildAtomicTempPath(targetPath: string): string {
  const dir = path.dirname(targetPath);
  const ext = path.extname(targetPath);
  const base = ext ? path.basename(targetPath, ext) : path.basename(targetPath);
  const nonce = `${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
  return path.join(dir, `${base}.${nonce}.tmp${ext}`);
}

/**
 * Renames tempPath -> targetPath with Windows-safe retries for transient
 * EPERM / EBUSY / EACCES file locks (Section 12).
 */
export function renameWithRetry(tempPath: string, targetPath: string, maxAttempts = 8): void {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      fs.renameSync(tempPath, targetPath);
      return;
    } catch (err) {
      lastErr = err;
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (!code || !RETRYABLE_RENAME_CODES.has(code) || attempt === maxAttempts) {
        throw err;
      }
      sleepSync(25 * attempt);
    }
  }
  throw lastErr;
}

/**
 * Writes text or binary content atomically via temp file + rename.
 */
export function writeFileAtomic(targetPath: string, content: string | Buffer): void {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const tempPath = buildAtomicTempPath(targetPath);

  try {
    if (typeof content === "string") {
      fs.writeFileSync(tempPath, content, "utf8");
    } else {
      fs.writeFileSync(tempPath, content);
    }
    renameWithRetry(tempPath, targetPath);
  } catch (err) {
    try {
      if (fs.existsSync(tempPath)) {
        fs.unlinkSync(tempPath);
      }
    } catch {
      // Ignore cleanup errors
    }
    throw err;
  }
}

export function writeJsonAtomic(targetPath: string, data: unknown): void {
  writeFileAtomic(targetPath, `${JSON.stringify(data, null, 2)}\n`);
}

export function readJsonIfExists<T>(targetPath: string): T | null {
  if (!fs.existsSync(targetPath)) {
    return null;
  }
  const raw = fs.readFileSync(targetPath, "utf8");
  return JSON.parse(raw) as T;
}
