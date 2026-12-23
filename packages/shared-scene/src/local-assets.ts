import fs from "node:fs";
import path from "node:path";

const ALLOWED_THREE_BUILD = new Set(["three.module.js", "three.core.js"]);
const ALLOWED_SHARED_SCENE = new Set([
  "easing.mjs",
  "character-presets.mjs",
  "character-rig.mjs",
  "studio-lighting.mjs",
]);

export interface SharedSceneAssetResolution {
  allowed: boolean;
  filePath?: string;
  contentType?: string;
}

/**
 * Strictly whitelists local browser assets served under http://meocam.local/
 * inside Playwright so external network access remains 100% blocked (Section 12).
 */
export function resolveSharedSceneAsset(
  urlString: string,
  workspaceRoot: string,
): SharedSceneAssetResolution {
  let parsed: URL;
  try {
    parsed = new URL(urlString);
  } catch {
    return { allowed: false };
  }

  if (parsed.protocol !== "http:" || parsed.hostname !== "meocam.local") {
    return { allowed: false };
  }

  const cleanPath = parsed.pathname.replace(/^\/+/, "");

  // 1. Core Three.js ES modules
  if (ALLOWED_THREE_BUILD.has(cleanPath)) {
    const baseDir = path.resolve(workspaceRoot, "node_modules", "three", "build");
    const candidate = path.resolve(baseDir, cleanPath);
    if (candidate.startsWith(baseDir + path.sep) && fs.existsSync(candidate)) {
      return {
        allowed: true,
        filePath: candidate,
        contentType: "application/javascript; charset=utf-8",
      };
    }
    return { allowed: false };
  }

  // 2. RoomEnvironment addon
  if (cleanPath === "three-addons/RoomEnvironment.js") {
    const candidate = path.resolve(
      workspaceRoot,
      "node_modules",
      "three",
      "examples",
      "jsm",
      "environments",
      "RoomEnvironment.js",
    );
    if (fs.existsSync(candidate)) {
      return {
        allowed: true,
        filePath: candidate,
        contentType: "application/javascript; charset=utf-8",
      };
    }
    return { allowed: false };
  }

  // 3. Shared-scene browser ES modules
  if (cleanPath.startsWith("shared-scene/")) {
    const fileName = cleanPath.slice("shared-scene/".length);
    if (!ALLOWED_SHARED_SCENE.has(fileName)) {
      return { allowed: false };
    }
    const baseDir = path.resolve(
      workspaceRoot,
      "packages",
      "shared-scene",
      "src",
      "browser",
    );
    const candidate = path.resolve(baseDir, fileName);
    if (candidate.startsWith(baseDir + path.sep) && fs.existsSync(candidate)) {
      return {
        allowed: true,
        filePath: candidate,
        contentType: "application/javascript; charset=utf-8",
      };
    }
    return { allowed: false };
  }

  return { allowed: false };
}
