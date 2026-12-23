import fs from "node:fs";
import path from "node:path";
import { DEFAULT_GEMINI_MODEL_FAST, DEFAULT_GEMINI_MODEL_MAIN } from "./types.ts";

/**
 * Loads key=value pairs from `<workspaceRoot>/.env` into `process.env`
 * ONLY when a key is currently unset/empty. Never overwrites explicit env vars
 * and never logs secret values.
 */
export function loadDotEnvIfPresent(workspaceRoot: string): {
  loaded: boolean;
  loadedKeys: string[];
} {
  const envPath = path.join(path.resolve(workspaceRoot), ".env");
  if (!fs.existsSync(envPath)) {
    return { loaded: false, loadedKeys: [] };
  }

  let raw = "";
  try {
    raw = fs.readFileSync(envPath, "utf8");
  } catch {
    return { loaded: false, loadedKeys: [] };
  }

  const loadedKeys: string[] = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;

    const key = trimmed.slice(0, eqIdx).trim().replace(/^export\s+/, "");
    if (!/^[A-Z0-9_]+$/i.test(key)) continue;

    let value = trimmed.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }

    const existing = process.env[key];
    if ((!existing || existing.trim() === "") && value !== "") {
      process.env[key] = value;
      loadedKeys.push(key);
    }
  }

  return { loaded: true, loadedKeys };
}

/**
 * Returns non-secret Gemini configuration status from server environment variables.
 * Never returns the API key itself.
 */
export function getGeminiEnvStatus(): {
  hasGeminiKey: boolean;
  modelMain: string;
  modelFast: string;
} {
  const key = process.env["GEMINI_API_KEY"]?.trim() ?? "";
  const modelMain = process.env["GEMINI_MODEL_MAIN"]?.trim() || DEFAULT_GEMINI_MODEL_MAIN;
  const modelFast = process.env["GEMINI_MODEL_FAST"]?.trim() || DEFAULT_GEMINI_MODEL_FAST;
  return {
    hasGeminiKey: key.length > 0,
    modelMain,
    modelFast,
  };
}

/**
 * Scrubs any accidental API key substring from diagnostic messages before logging or returning to clients.
 */
export function sanitizeSecretsFromText(text: string, knownSecret?: string): string {
  let clean = text;
  const secret = knownSecret?.trim() || process.env["GEMINI_API_KEY"]?.trim() || "";
  if (secret.length >= 6) {
    clean = clean.split(secret).join("[REDACTED_KEY]");
  }
  clean = clean.replace(/AIza[0-9A-Za-z_-]{16,}/g, "[REDACTED_KEY]");
  return clean;
}
