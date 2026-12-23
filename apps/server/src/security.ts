import path from "node:path";
import { isSafeSlug } from "@meocam/schema";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

function stripPort(hostHeader: string): string {
  const trimmed = hostHeader.trim().toLowerCase();
  if (trimmed.startsWith("[")) {
    const closeIdx = trimmed.indexOf("]");
    return closeIdx >= 0 ? trimmed.slice(0, closeIdx + 1) : trimmed;
  }
  const colonIdx = trimmed.indexOf(":");
  return colonIdx >= 0 ? trimmed.slice(0, colonIdx) : trimmed;
}

export interface HostOriginPolicy {
  allowPreviewHosts: boolean;
}

export function isAllowedHost(hostHeader: string | undefined, policy: HostOriginPolicy): boolean {
  if (!hostHeader) return false;
  const hostname = stripPort(hostHeader);
  if (LOCAL_HOSTS.has(hostname)) {
    return true;
  }
  if (policy.allowPreviewHosts && (hostname.endsWith(".run.app") || hostname.endsWith(".googleusercontent.com"))) {
    return true;
  }
  return false;
}

export function isAllowedOrigin(
  originHeader: string | undefined,
  hostHeader: string | undefined,
  policy: HostOriginPolicy,
): boolean {
  // Same-origin GET / non-browser requests may omit Origin
  if (!originHeader) {
    return true;
  }
  let parsed: URL;
  try {
    parsed = new URL(originHeader);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return false;
  }
  const originHost = parsed.hostname.toLowerCase();
  if (LOCAL_HOSTS.has(originHost)) {
    return true;
  }
  if (policy.allowPreviewHosts && hostHeader) {
    const reqHost = stripPort(hostHeader);
    if (originHost === reqHost) {
      return true;
    }
    if (originHost.endsWith(".run.app") || originHost.endsWith(".googleusercontent.com")) {
      return true;
    }
  }
  return false;
}

/**
 * Validates project slug and confines directory strictly inside `projectsRoot`.
 */
export function resolveConfinedProjectDir(projectsRoot: string, slug: string): string | null {
  if (!isSafeSlug(slug)) {
    return null;
  }
  const base = path.resolve(projectsRoot);
  const resolved = path.resolve(base, slug);
  if (!resolved.startsWith(base + path.sep)) {
    return null;
  }
  return resolved;
}

/**
 * Resolves a relative file path strictly inside `baseDir` (blocks traversal & null bytes).
 */
export function resolveConfinedSubpath(baseDir: string, relPath: string): string | null {
  if (!relPath || relPath.includes("\0")) {
    return null;
  }
  const cleanRel = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const base = path.resolve(baseDir);
  const resolved = path.resolve(base, cleanRel);
  if (!resolved.startsWith(base + path.sep)) {
    return null;
  }
  return resolved;
}
