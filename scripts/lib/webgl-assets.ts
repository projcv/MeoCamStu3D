import fs from "node:fs";
import path from "node:path";

const ALLOWED_THREE_FILES = new Set(["three.module.js", "three.core.js"]);

export interface LocalAssetResolution {
  allowed: boolean;
  filePath?: string;
  contentType?: string;
}

export function resolveLocalThreeAsset(urlString: string, threeBuildDir: string): LocalAssetResolution {
  let parsed: URL;
  try {
    parsed = new URL(urlString);
  } catch {
    return { allowed: false };
  }

  if (parsed.protocol !== "http:" || parsed.hostname !== "meocam.local") {
    return { allowed: false };
  }

  const trimmed = parsed.pathname.replace(/^\/+/, "");
  if (!ALLOWED_THREE_FILES.has(trimmed)) {
    return { allowed: false };
  }

  const resolvedBuildDir = path.resolve(threeBuildDir);
  const candidate = path.resolve(resolvedBuildDir, trimmed);
  if (!candidate.startsWith(resolvedBuildDir + path.sep)) {
    return { allowed: false };
  }

  if (!fs.existsSync(candidate)) {
    return { allowed: false };
  }

  return {
    allowed: true,
    filePath: candidate,
    contentType: "application/javascript; charset=utf-8",
  };
}
